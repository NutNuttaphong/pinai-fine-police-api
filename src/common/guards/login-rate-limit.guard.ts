import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Request } from 'express';

interface AttemptBucket {
  timestamps: number[];
}

@Injectable()
export class LoginRateLimitGuard implements CanActivate {
  private readonly buckets = new Map<string, AttemptBucket>();
  private readonly windowMs = Number(process.env.LOGIN_RATE_WINDOW_MS || 60_000);
  private readonly maxAttempts = Number(process.env.LOGIN_RATE_MAX_ATTEMPTS || 20);
  private readonly maxTrackedKeys = 5_000;

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const rawIdentifier =
      typeof req.body?.officerCode === 'string'
        ? req.body.officerCode
        : typeof req.body?.referenceNo === 'string'
          ? req.body.referenceNo
          : '';
    const identifier = rawIdentifier.trim().toUpperCase().slice(0, 64);

    const ipKey = `ip:${ip}`;
    const acctKey = identifier ? `acct:${ip}:${identifier}` : null;

    const now = Date.now();
    this.pruneIfNeeded(now);

    // 1. Per-IP cap blocks password spraying across different officerCode / referenceNo values (BUG-012)
    const ipBucket = this.getFreshBucket(ipKey, now);
    if (ipBucket.timestamps.length >= this.maxAttempts) {
      throw new HttpException(
        'มีการพยายามเข้าสู่ระบบบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่อีกครั้ง',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // 2. Per-IP+Account cap throttles targeted brute-force attempts on one account
    let acctBucket: AttemptBucket | null = null;
    if (acctKey) {
      acctBucket = this.getFreshBucket(acctKey, now);
      if (acctBucket.timestamps.length >= this.maxAttempts) {
        throw new HttpException(
          'มีการพยายามเข้าสู่ระบบบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่อีกครั้ง',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    ipBucket.timestamps.push(now);
    this.buckets.set(ipKey, ipBucket);
    if (acctKey && acctBucket) {
      acctBucket.timestamps.push(now);
      this.buckets.set(acctKey, acctBucket);
    }
    return true;
  }

  private getFreshBucket(key: string, now: number): AttemptBucket {
    const bucket = this.buckets.get(key) ?? { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter(
      (ts) => now - ts < this.windowMs,
    );
    return bucket;
  }

  private pruneIfNeeded(now: number): void {
    if (this.buckets.size < this.maxTrackedKeys) return;
    for (const [k, v] of this.buckets.entries()) {
      const valid = v.timestamps.filter((ts) => now - ts < this.windowMs);
      if (valid.length === 0) {
        this.buckets.delete(k);
      } else {
        v.timestamps = valid;
      }
    }
    // Hard eviction cap against unbounded memory growth under spray floods
    while (this.buckets.size >= this.maxTrackedKeys) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
  }
}
