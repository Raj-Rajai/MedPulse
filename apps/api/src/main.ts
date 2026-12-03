import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import express from 'express';
import type { Express, NextFunction, Request, Response } from 'express';
import compression from 'compression';
import { AppModule } from './app.module';
import { ApiExceptionFilter } from './common/api-exception.filter';
import { JsonExpressAdapter } from './common/json-express.adapter';
import { apiPreRouteMiddleware } from './common/pre-route.middleware';
import { registerPortals, SPA_INDEX } from './portals/portals';

export async function createApp(): Promise<NestExpressApplication> {
    const server: Express = express();
    const app = await NestFactory.create<NestExpressApplication>(AppModule, new JsonExpressAdapter(server), {
        bodyParser: false,
        logger: ['error', 'warn'],
    });

    // Compress JSON/CSV/HTML/JS/CSS responses (65-80% smaller wire transfer)
    server.use(compression({ threshold: 1024 }));

    // Request body parsers (same as the original server.js)
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));
    server.use('/api', (req, res, next) => {
        res.setHeader('Cache-Control', 'no-store, private');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers.origin) {
            let originHost: string;
            try { originHost = new URL(req.headers.origin).host; }
            catch { return res.status(403).json({ error: 'Invalid request origin.' }); }
            if (originHost !== req.headers.host) return res.status(403).json({ error: 'Cross-origin changes are not allowed.' });
        }
        next();
    });

    // Portal page routes + shared/static assets
    registerPortals(server);

    // Field-location enforcement + /hospital/fap auth, before any API controller
    app.use('/api', apiPreRouteMiddleware(app));

    app.setGlobalPrefix('api');
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.init();

    // Express-level errors raised before a controller (e.g. malformed JSON bodies):
    // same as the original centralized errorHandler, then the SPA fallback.
    server.use((err: { status?: number; message?: string }, req: Request, res: Response, next: NextFunction) => {
        console.error('Unhandled server error:', err);
        if (req.originalUrl && req.originalUrl.startsWith('/api')) {
            return res.status(err.status || 500).json({ error: err.message || 'Internal server error', status: err.status || 500 });
        }
        next(err);
    });

    return app;
}

async function bootstrap() {
    const PORT = Number(process.env.PORT) || 3000;
    const app = await createApp();
    const server = app.getHttpServer();

    server.on('error', (err: any) => {
        if (err.code === 'ENOBUFS' || err.code === 'ECONNRESET' || err.code === 'EPIPE' || err.code === 'ETIMEDOUT') {
            console.warn(`[Server] Handled transient network error: ${err.code}`);
            return;
        }
        console.error('[Server] Server error:', err);
    });

    await app.listen(PORT, '0.0.0.0');
    console.log(`====================================================`);
    console.log(`🏥 MedPulse Community Health Platform (NestJS + TypeScript)`);
    console.log(`🚀 Server running at: http://localhost:${PORT}`);
    console.log(`🏠 Home (portal chooser): http://localhost:${PORT}/`);
    console.log(`👨‍⚕️ Student sign-in:     http://localhost:${PORT}/student/login   (or http://student.localhost:${PORT})`);
    console.log(`👑 Admin sign-in:       http://localhost:${PORT}/admin/login     (or http://admin.localhost:${PORT})`);
    console.log(`🏥 Patient sign-in:     http://localhost:${PORT}/patient/login   (or http://patient.localhost:${PORT})`);
    console.log(`🏨 Hospital sign-in:    http://localhost:${PORT}/hospital/login  (or http://hospital.localhost:${PORT})`);
    console.log(`====================================================`);
}

if (require.main === module) {
    void bootstrap();
}

export { SPA_INDEX };
