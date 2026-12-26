import { Global, Module } from '@nestjs/common';
import { EvidenceStorageService } from './storage.adapter';

@Global()
@Module({
  providers: [EvidenceStorageService],
  exports: [EvidenceStorageService],
})
export class StorageModule {}
