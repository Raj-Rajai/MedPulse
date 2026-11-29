import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { DatabaseService } from '../../database/database.service';
import type { Db } from '../../database/db.types';
import { Row } from '../../common/row';
import { StatusError } from '../../common/http-error';

const hash = (value: string) => createHash('sha256').update(value).digest();
function number(value: unknown, name: string, min: number, max: number): number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
        throw new StatusError(`${name} must be a number between ${min} and ${max}`, 400);
    }
    return value;
}

@Injectable()
export class AttendanceClusterService implements OnModuleInit, OnModuleDestroy {
    private timer?: ReturnType<typeof setTimeout>;
    private expiring = false;
    private destroyed = false;
    private readonly logger = new Logger(AttendanceClusterService.name);
    constructor(private readonly database: DatabaseService) {}
    private get db() {
        return this.database.db;
    }

    onModuleInit() {
        void this.runExpiryAndScheduleNext();
    }

    onModuleDestroy() {
        this.destroyed = true;
        if (this.timer) clearTimeout(this.timer);
    }

    /** Schedules a single wake-up timer strictly at the earliest active cluster deadline (0 idle polling). */
    private async scheduleNextExpiry(): Promise<void> {
        if (this.destroyed) return;
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = undefined;
        }
        try {
            const next = await this.db.queryOne<{ ends_at: number | string | null }>(
                'SELECT MIN(ends_at) AS ends_at FROM attendance_clusters WHERE closed_at IS NULL',
            );
            if (!next || next.ends_at === null || next.ends_at === undefined) return;
            const delay = Math.max(250, Math.min(Number(next.ends_at) - Date.now() + 50, 2_147_000_000));
            this.timer = setTimeout(() => { void this.runExpiryAndScheduleNext(); }, delay);
            this.timer.unref();
        } catch (error) {
            this.logger.error('Failed to schedule next attendance expiry', error);
        }
    }

    private async runExpiryAndScheduleNext(): Promise<void> {
        if (this.expiring || this.destroyed) return;
        this.expiring = true;
        try {
            await this.expire();
        } catch (error) {
            this.logger.error('Attendance expiry failed; will retry', error);
        } finally {
            this.expiring = false;
            void this.scheduleNextExpiry();
        }
    }

    private async event(db: Db, id: string, studentId: number | null, event: string, distance: number | null = null): Promise<void> {
        await db.execute(
            `INSERT INTO attendance_cluster_events
             (cluster_id, student_id, event, distance_m, created_at) VALUES ($1, $2, $3, $4, $5)`,
            id,
            studentId !== null ? Number(studentId) : null,
            event,
            distance,
            BigInt(Date.now()),
        );
    }

    private async getCluster(db: Db, id: unknown, collegeId: number): Promise<Row> {
        const cluster = await db.queryOne(
            'SELECT * FROM attendance_clusters WHERE id = $1 AND college_id = $2',
            String(id ?? ''),
            Number(collegeId),
        );
        if (!cluster) throw new StatusError('Attendance cluster not found', 404);
        return cluster;
    }

    private active(cluster: Row) {
        if (cluster.closed_at !== null || Date.now() >= Number(cluster.ends_at)) {
            throw new StatusError('Attendance cluster has ended', 409);
        }
    }

    private async member(db: Db, clusterId: string, studentId: number): Promise<Row> {
        const member = await db.queryOne(
            'SELECT * FROM attendance_cluster_members WHERE cluster_id = $1 AND student_id = $2',
            clusterId,
            Number(studentId),
        );
        if (!member) throw new StatusError('Student is not on this attendance roster', 403);
        return member;
    }

    async start(collegeId: number, adminId: number | null, lectureId: unknown, body: Row): Promise<Row> {
        await this.expire();
        if (!adminId) throw new StatusError('Faculty account required', 403);
        const radius = number(body.radius_m ?? 1, 'radius_m', 0.1, 100);
        const duration = number(body.duration_seconds ?? 300, 'duration_seconds', 10, 3600);
        const txPower = number(body.tx_power_at_1m ?? -59, 'tx_power_at_1m', -100, -20);
        const exponent = number(body.path_loss_exponent ?? 2, 'path_loss_exponent', 1, 6);
        if (!Array.isArray(body.student_ids) || !body.student_ids.length || body.student_ids.length > 2000) {
            throw new StatusError('student_ids must contain the class roster (1 to 2000 IDs)', 400);
        }
        const ids = [...new Set<number>(body.student_ids.map((id: unknown) => {
            const value = number(id, 'student_id', 1, Number.MAX_SAFE_INTEGER);
            if (!Number.isInteger(value)) throw new StatusError('student_id must be an integer', 400);
            return value;
        }))];

        const result = await this.db.inTransaction(async (tx) => {
            const lecture = await tx.queryOne(
                'SELECT * FROM academic_lectures WHERE id = $1 AND college_id = $2',
                Number(lectureId),
                Number(collegeId),
            );
            if (!lecture) throw new StatusError('Lecture session not found', 404);
            if (await tx.queryOne('SELECT id FROM attendance_clusters WHERE lecture_id = $1', Number(lecture.id))) {
                throw new StatusError('This lecture already has an attendance cluster', 409);
            }
            const validStudents = await tx.queryOne<{ c: number }>(
                'SELECT COUNT(*) AS c FROM students WHERE id = ANY($1::int[]) AND college_id = $2',
                ids,
                Number(collegeId),
            );
            if (Number(validStudents?.c || 0) !== ids.length) {
                throw new StatusError('Every roster student must belong to this college', 400);
            }
            const conflict = await tx.queryOne(
                `SELECT m.student_id FROM attendance_cluster_members m
                 JOIN attendance_clusters c ON c.id = m.cluster_id
                 JOIN academic_lectures l ON l.id = c.lecture_id
                 WHERE m.student_id = ANY($1::int[]) AND l.lecture_date = $2 AND l.lecture_no = $3
                 LIMIT 1`,
                ids,
                lecture.lecture_date,
                Number(lecture.lecture_no),
            );
            if (conflict) {
                throw new StatusError('A roster student already has a cluster for this lecture slot', 409);
            }
            const id = randomUUID();
            const token = randomBytes(32).toString('hex');
            const now = Date.now();
            const endsAt = now + duration * 1000;
            await tx.execute(
                `INSERT INTO attendance_clusters
                 (id, lecture_id, college_id, admin_id, anchor_token_hash, radius_m, tx_power_at_1m,
                  path_loss_exponent, started_at, ends_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
                id,
                Number(lecture.id),
                Number(collegeId),
                Number(adminId),
                hash(token).toString('hex'),
                radius,
                txPower,
                exponent,
                BigInt(now),
                BigInt(endsAt),
            );
            await tx.execute(
                'INSERT INTO attendance_cluster_members (cluster_id, student_id) SELECT $1, UNNEST($2::int[])',
                id,
                ids,
            );
            await tx.execute(
                `UPDATE academic_lectures
                 SET attendance_requested = 1,
                     attendance_requested_at = to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
                 WHERE id = $1`,
                Number(lecture.id),
            );
            await this.event(tx, id, null, 'started');
            return {
                success: true,
                cluster_id: id,
                lecture_id: lecture.id,
                radius_m: radius,
                started_at: now,
                ends_at: endsAt,
                anchor_token: token,
                attendance_requested: true,
                proximity_method: 'bluetooth_rssi_estimate',
            };
        });
        void this.scheduleNextExpiry();
        return result;
    }

    private async close(tx: Db, cluster: Row, now: number): Promise<void> {
        const lecture = (await tx.queryOne('SELECT * FROM academic_lectures WHERE id = $1', Number(cluster.lecture_id)))!;
        await tx.execute(
            `INSERT INTO academic_attendance
             (lecture_id, student_id, lecture_date, lecture_no, status, remarks)
             SELECT $1, m.student_id, $2, $3, 'Absent', 'Attendance cluster ended without an accepted check-in'
             FROM attendance_cluster_members m WHERE m.cluster_id = $4 AND m.accepted_at IS NULL
             ON CONFLICT (student_id, lecture_date, lecture_no) DO NOTHING`,
            Number(lecture.id),
            lecture.lecture_date,
            Number(lecture.lecture_no),
            cluster.id,
        );
        await tx.execute('UPDATE attendance_clusters SET closed_at = $1 WHERE id = $2', BigInt(now), cluster.id);
        await tx.execute('UPDATE attendance_cluster_members SET challenge = NULL, verified_until = NULL WHERE cluster_id = $1', cluster.id);
        await tx.execute('UPDATE academic_lectures SET attendance_requested = 0 WHERE id = $1', Number(lecture.id));
        await this.event(tx, cluster.id, null, 'closed');
    }

    async expire(): Promise<void> {
        const now = Date.now();
        const expired = await this.db.queryAll(
            'SELECT * FROM attendance_clusters WHERE closed_at IS NULL AND ends_at <= $1',
            BigInt(now),
        );
        if (expired.length === 0) return;
        await this.db.inTransaction(async (tx) => {
            const txNow = Date.now();
            const due = await tx.queryAll(
                'SELECT * FROM attendance_clusters WHERE closed_at IS NULL AND ends_at <= $1',
                BigInt(txNow),
            );
            for (const cluster of due) {
                await this.close(tx, cluster, txNow);
            }
        });
    }

    async end(collegeId: number, id: unknown): Promise<Row> {
        await this.expire();
        return this.db.inTransaction(async (tx) => {
            const cluster = await this.getCluster(tx, id, collegeId);
            if (cluster.closed_at === null) await this.close(tx, cluster, Date.now());
            return { success: true, cluster_id: cluster.id, status: 'closed' };
        });
    }

    async inspect(collegeId: number, id: unknown): Promise<Row> {
        await this.expire();
        const cluster = await this.getCluster(this.db, id, collegeId);
        const { anchor_token_hash: _secret, ...safe } = cluster;
        const [students, events] = await Promise.all([
            this.db.queryAll(
                `SELECT m.student_id, s.name, s.roll_number, s.batch_year,
                        m.joined_at, m.accepted_at, m.distance_m, m.verified_until,
                        a.status AS attendance_status
                 FROM attendance_cluster_members m
                 JOIN students s ON s.id = m.student_id
                 JOIN academic_lectures l ON l.id = $1
                 LEFT JOIN academic_attendance a ON a.student_id = m.student_id
                     AND a.lecture_date = l.lecture_date AND a.lecture_no = l.lecture_no
                 WHERE m.cluster_id = $2`,
                Number(cluster.lecture_id),
                cluster.id,
            ),
            this.db.queryAll(
                'SELECT student_id, event, distance_m, created_at FROM attendance_cluster_events WHERE cluster_id = $1 ORDER BY id',
                cluster.id,
            ),
        ]);
        const now = Date.now();
        return {
            ...safe,
            server_now: now,
            students,
            present: students.filter((s) => s.attendance_status === 'Present').length,
            joined: students.filter((s) => s.joined_at !== null).length,
            verified: students.filter((s) => s.accepted_at !== null || (s.verified_until && s.verified_until > now)).length,
            pending: students.filter((s) => !s.attendance_status).length,
            events,
        };
    }

    async list(student: Row): Promise<Row[]> {
        await this.expire();
        return this.db.queryAll(
            `SELECT c.id AS cluster_id, c.lecture_id, c.radius_m, c.started_at, c.ends_at,
                    m.accepted_at, m.joined_at, l.subject_name, l.lecture_date, l.room_no, l.faculty_name,
                    $1::bigint AS server_now
             FROM attendance_clusters c
             JOIN attendance_cluster_members m ON m.cluster_id = c.id
             JOIN academic_lectures l ON l.id = c.lecture_id
             WHERE c.college_id = $2 AND m.student_id = $3 AND c.closed_at IS NULL`,
            BigInt(Date.now()),
            Number(student.college_id),
            Number(student.id),
        );
    }

    async forLecture(collegeId: number, lectureId: unknown): Promise<Row> {
        const lecture = await this.db.queryOne(
            'SELECT id FROM academic_lectures WHERE id = $1 AND college_id = $2',
            Number(lectureId),
            Number(collegeId),
        );
        if (!lecture) throw new StatusError('Lecture session not found', 404);
        const cluster = await this.db.queryOne('SELECT id FROM attendance_clusters WHERE lecture_id = $1', Number(lecture.id));
        return { cluster: cluster ? await this.inspect(collegeId, cluster.id) : null };
    }

    async studentRoom(student: Row, id: unknown): Promise<Row> {
        await this.expire();
        const cluster = await this.getCluster(this.db, id, Number(student.college_id));
        const member = await this.member(this.db, cluster.id, Number(student.id));
        const lecture = (await this.db.queryOne('SELECT * FROM academic_lectures WHERE id = $1', Number(cluster.lecture_id)))!;
        const [attendance, lastObservation] = await Promise.all([
            this.db.queryOne(
                'SELECT status FROM academic_attendance WHERE student_id = $1 AND lecture_date = $2 AND lecture_no = $3',
                Number(student.id),
                lecture.lecture_date,
                Number(lecture.lecture_no),
            ),
            this.db.queryOne(
                `SELECT event FROM attendance_cluster_events
                 WHERE cluster_id = $1 AND student_id = $2 AND event IN ('outside_radius', 'proximity_verified')
                 ORDER BY id DESC LIMIT 1`,
                cluster.id,
                Number(student.id),
            ),
        ]);
        return {
            cluster_id: cluster.id,
            lecture_id: cluster.lecture_id,
            subject_name: lecture.subject_name,
            faculty_name: lecture.faculty_name,
            room_no: lecture.room_no,
            lecture_date: lecture.lecture_date,
            radius_m: cluster.radius_m,
            started_at: cluster.started_at,
            ends_at: cluster.ends_at,
            closed_at: cluster.closed_at,
            server_now: Date.now(),
            joined_at: member.joined_at,
            accepted_at: member.accepted_at,
            verified_until: member.verified_until,
            attendance_status: attendance?.status ?? null,
            last_observation: lastObservation?.event ?? null,
        };
    }

    async join(student: Row, id: unknown): Promise<Row> {
        await this.expire();
        await this.db.inTransaction(async (tx) => {
            const cluster = await this.getCluster(tx, id, Number(student.college_id));
            this.active(cluster);
            const member = await this.member(tx, cluster.id, Number(student.id));
            if (member.joined_at === null) {
                await tx.execute(
                    'UPDATE attendance_cluster_members SET joined_at = $1 WHERE cluster_id = $2 AND student_id = $3',
                    BigInt(Date.now()),
                    cluster.id,
                    Number(student.id),
                );
                await this.event(tx, cluster.id, Number(student.id), 'joined');
            }
        });
        return this.studentRoom(student, id);
    }

    async challenge(student: Row, id: unknown): Promise<Row> {
        await this.join(student, id);
        return this.db.inTransaction(async (tx) => {
            const cluster = await this.getCluster(tx, id, Number(student.college_id));
            this.active(cluster);
            const member = await this.member(tx, cluster.id, Number(student.id));
            if (member.accepted_at !== null) throw new StatusError('Attendance already recorded', 409);
            const challenge = randomBytes(32).toString('hex');
            const now = Date.now();
            const expiresAt = Math.min(now + 30000, Number(cluster.ends_at));
            await tx.execute(
                `UPDATE attendance_cluster_members
                 SET challenge = $1, challenge_issued_at = $2, challenge_expires_at = $3, verified_until = NULL
                 WHERE cluster_id = $4 AND student_id = $5`,
                challenge,
                BigInt(now),
                BigInt(expiresAt),
                cluster.id,
                Number(student.id),
            );
            return { cluster_id: cluster.id, student_id: student.id, challenge, expires_at: expiresAt };
        });
    }

    async observe(collegeId: number, adminId: number, id: unknown, token: string, body: Row): Promise<Row> {
        await this.expire();
        return this.db.inTransaction(async (tx) => {
            const cluster = await this.getCluster(tx, id, collegeId);
            this.active(cluster);
            if (Number(cluster.admin_id) !== Number(adminId) || !timingSafeEqual(hash(token), Buffer.from(cluster.anchor_token_hash, 'hex'))) {
                throw new StatusError('Invalid faculty anchor credentials', 403);
            }
            const member = await this.member(tx, cluster.id, number(body.student_id, 'student_id', 1, Number.MAX_SAFE_INTEGER));
            const now = Date.now();
            if (typeof body.challenge !== 'string' || body.challenge !== member.challenge || now >= Number(member.challenge_expires_at)) {
                throw new StatusError('Invalid or expired Bluetooth challenge', 403);
            }
            if (!Array.isArray(body.samples) || body.samples.length < 5 || body.samples.length > 50) {
                throw new StatusError('Provide 5 to 50 timestamped Bluetooth RSSI samples', 400);
            }
            const samples = body.samples.map((sample: Row) => {
                if (!sample || typeof sample !== 'object') throw new StatusError('Invalid RSSI sample', 400);
                return {
                    rssi: number(sample.rssi, 'rssi', -127, -1),
                    at: number(sample.observed_at, 'observed_at', Math.max(Number(member.challenge_issued_at), now - 10000), now),
                };
            });
            for (let i = 1; i < samples.length; i++) {
                if (samples[i].at <= samples[i - 1].at) throw new StatusError('RSSI samples must have increasing timestamps', 400);
            }
            if (samples[samples.length - 1].at - samples[0].at < 1000) throw new StatusError('RSSI sampling must span at least one second', 400);
            const distance = Math.pow(10, (cluster.tx_power_at_1m - Math.min(...samples.map((s: any) => s.rssi))) / (10 * cluster.path_loss_exponent));
            const allowed = distance <= cluster.radius_m;
            const verifiedUntil = Math.min(samples[samples.length - 1].at + 10000, Number(cluster.ends_at));
            await tx.execute(
                `UPDATE attendance_cluster_members SET challenge = NULL, verified_until = $1, distance_m = $2
                 WHERE cluster_id = $3 AND student_id = $4`,
                allowed ? BigInt(verifiedUntil) : null,
                distance,
                cluster.id,
                Number(member.student_id),
            );
            await this.event(tx, cluster.id, Number(member.student_id), allowed ? 'proximity_verified' : 'outside_radius', distance);
            return {
                allowed,
                distance_m: distance,
                radius_m: cluster.radius_m,
                verified_until: allowed ? verifiedUntil : null,
                proximity_method: 'bluetooth_rssi_estimate',
            };
        });
    }

    async fill(student: Row, body: Row): Promise<Row> {
        await this.expire();
        return this.db.inTransaction(async (tx) => {
            const cluster = body.cluster_id
                ? await this.getCluster(tx, body.cluster_id, Number(student.college_id))
                : await tx.queryOne(
                    'SELECT * FROM attendance_clusters WHERE lecture_id = $1 AND college_id = $2',
                    Number(body.lecture_id),
                    Number(student.college_id),
                );
            if (!cluster) throw new StatusError('An active Bluetooth attendance cluster is required', 409);
            this.active(cluster);
            const member = await this.member(tx, cluster.id, Number(student.id));
            if (body.status !== undefined && body.status !== 'Present') throw new StatusError('Students can only check in as Present', 400);
            if (member.accepted_at !== null) {
                const record = await tx.queryOne(
                    'SELECT status FROM academic_attendance WHERE lecture_id = $1 AND student_id = $2',
                    Number(cluster.lecture_id),
                    Number(student.id),
                );
                if (record?.status !== 'Present') throw new StatusError('Faculty has changed this attendance record', 409);
                return { success: true, lecture_id: cluster.lecture_id, status: 'Present', already_recorded: true };
            }
            if (!member.verified_until || Date.now() >= Number(member.verified_until) || member.distance_m > cluster.radius_m) {
                throw new StatusError('Fresh faculty-observed Bluetooth proximity within the session radius is required', 403);
            }
            const lecture = (await tx.queryOne('SELECT * FROM academic_lectures WHERE id = $1', Number(cluster.lecture_id)))!;
            const existing = await tx.queryOne(
                'SELECT id FROM academic_attendance WHERE student_id = $1 AND lecture_date = $2 AND lecture_no = $3',
                Number(student.id),
                lecture.lecture_date,
                Number(lecture.lecture_no),
            );
            if (existing) throw new StatusError('Attendance already exists; ask faculty to correct the register', 409);
            await tx.execute(
                `INSERT INTO academic_attendance (lecture_id, student_id, lecture_date, lecture_no, status, remarks)
                 VALUES ($1, $2, $3, $4, 'Present', 'Bluetooth cluster check-in (estimated proximity)')`,
                Number(lecture.id),
                Number(student.id),
                lecture.lecture_date,
                Number(lecture.lecture_no),
            );
            await tx.execute(
                'UPDATE attendance_cluster_members SET accepted_at = $1, verified_until = NULL WHERE cluster_id = $2 AND student_id = $3',
                BigInt(Date.now()),
                cluster.id,
                Number(student.id),
            );
            await this.event(tx, cluster.id, Number(student.id), 'present', member.distance_m);
            return { success: true, lecture_id: lecture.id, status: 'Present' };
        });
    }

    async assertLectureEditable(lectureId: unknown): Promise<void> {
        if (await this.db.queryOne('SELECT id FROM attendance_clusters WHERE lecture_id = $1', Number(lectureId))) {
            throw new StatusError('A lecture with a cluster cannot be rescheduled or deleted; correct attendance through the faculty register', 409);
        }
    }

    async recordManualChange(studentId: number, date: string, slot: number, adminId: number, status: string, db: Db = this.db): Promise<void> {
        const clusters = await db.queryAll(
            `SELECT c.id FROM attendance_clusters c
             JOIN attendance_cluster_members m ON m.cluster_id = c.id
             JOIN academic_lectures l ON l.id = c.lecture_id
             WHERE m.student_id = $1 AND l.lecture_date = $2 AND l.lecture_no = $3`,
            Number(studentId),
            date,
            Number(slot),
        );
        for (const cluster of clusters) {
            await this.event(db, cluster.id, Number(studentId), `faculty_override:${adminId}:${status}`);
        }
    }
}
