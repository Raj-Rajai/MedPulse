/**
 * SAL Hospital (Science City) contact numbers and published charges, shown in the patient portal.
 *
 * The hospital record's own contact_phone is SAL's emergency line, so for SAL the portal shows two
 * numbers: the official OPD number (calls, WhatsApp, appointments) and the emergency number.
 * Any other hospital keeps its single contact_phone for both.
 */
import type { Hospital } from './types';
import { digits } from './util';

export const SAL_OPD_PHONE = '6357007130';
export const SAL_EMERGENCY_PHONE = '6357009495';

export function isSalHospital(h: Hospital | null | undefined): boolean {
    return !h || /\bsal\b/i.test(h.name || '');
}

export interface HospitalContacts {
    /** Official OPD number: helpdesk calls, WhatsApp, appointments. */
    opd: string;
    /** Emergency number (24×7). Empty when the hospital has none on file. */
    emergency: string;
}

export function hospitalContacts(h: Hospital | null | undefined): HospitalContacts {
    if (isSalHospital(h)) return { opd: SAL_OPD_PHONE, emergency: digits(h?.contact_phone) || SAL_EMERGENCY_PHONE };
    const phone = digits(h?.contact_phone);
    return { opd: phone, emergency: phone };
}

/** 6357007130 → "63570 07130" (easier to read aloud and dial). */
export function formatPhone(phone: string): string {
    const d = digits(phone);
    return d.length === 10 ? `${d.slice(0, 5)} ${d.slice(5)}` : d;
}

/** Charges as printed on SAL Hospital's tariff sheet, with effect from 1 Nov 2026. */
export const CHARGES_EFFECTIVE = '1 November 2026';

export interface RoomTariff {
    id: 'general' | 'special' | 'picu' | 'icu';
    name: string;
    note: string;
    room: number;
    doctorVisit: number;
    /** null = not applicable (NA on the sheet). */
    nursing: number | null;
}

export const ROOM_TARIFFS: RoomTariff[] = [
    { id: 'general', name: 'General room', note: 'Shared ward bed', room: 500, doctorVisit: 500, nursing: null },
    { id: 'special', name: 'Special room', note: 'Private room', room: 2000, doctorVisit: 1000, nursing: null },
    { id: 'picu', name: 'PICU / NICU', note: 'Paediatric & newborn intensive care', room: 1000, doctorVisit: 500, nursing: null },
    { id: 'icu', name: 'ICU', note: 'Intensive care unit', room: 2000, doctorVisit: 1000, nursing: null },
];

export const ROOM_NOTE = "Charges are per day. A total of 2 doctor's visits per day will be charged.";

export interface ServiceCharge {
    name: string;
    detail?: string;
    /** 0 = free. */
    amount: number;
}

export const SERVICE_CHARGES: ServiceCharge[] = [
    { name: 'Day care / Emergency', amount: 500 },
    { name: 'E.C.G.', amount: 100 },
    { name: 'R.B.S.', detail: 'Random blood sugar', amount: 50 },
    { name: 'X-Ray', amount: 200 },
    { name: 'USG (Abdomen)', detail: 'Ultrasound', amount: 200 },
];

export const OPD_CHARGES: ServiceCharge[] = [
    { name: 'OPD first consultation', amount: 100 },
    { name: 'OPD first follow-up', amount: 0 },
    { name: 'OPD follow-up consultation', detail: 'Till 1 month', amount: 50 },
    { name: 'OPD cross reference', detail: 'Within 3 days', amount: 0 },
    { name: 'Emergency consultation', detail: '8:00 PM to 8:00 AM', amount: 500 },
];

export const rupees = (n: number): string => `₹${n.toLocaleString('en-IN')}`;
