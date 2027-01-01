import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { validateSecurityEnv } from './common/config/env.validation';
import { GlobalHttpExceptionFilter } from './common/filters/http-exception.filter';

async function bootstrap() {
  validateSecurityEnv();
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Respect X-Forwarded-For behind Nginx / reverse proxy (BUG-012)
  const trustProxyRaw = process.env.TRUST_PROXY;
  if (trustProxyRaw === 'false' || trustProxyRaw === '0') {
    app.set('trust proxy', false);
  } else if (trustProxyRaw && Number.isFinite(Number(trustProxyRaw))) {
    app.set('trust proxy', Number(trustProxyRaw));
  } else {
    app.set('trust proxy', 1);
  }

  app.use(helmet());
  app.useGlobalFilters(new GlobalHttpExceptionFilter());
  app.setGlobalPrefix('api/v1');
  const corsOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  app.enableCors({
    origin: corsOrigins.length === 1 ? corsOrigins[0] : corsOrigins,
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  // Disable public Swagger UI in production unless explicitly enabled (BUG-018)
  if (
    process.env.NODE_ENV !== 'production' ||
    process.env.ENABLE_SWAGGER === 'true'
  ) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Pinai Fine Police API')
      .setDescription(
        'API ระบบบริหารจัดการสำนวนพินัยจราจร (พ.ร.บ. ว่าด้วยการปรับเป็นพินัย พ.ศ. 2565)',
      )
      .setVersion('1.0')
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document);
  }

  const port = Number(process.env.PORT || 3000);
  await app.listen(port);
  console.log(`Pinai Fine Police API listening on http://localhost:${port}/api/v1`);
}

bootstrap();
