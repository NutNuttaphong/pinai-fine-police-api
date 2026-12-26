import { Module } from '@nestjs/common';
import { CasesController } from './cases.controller';
import { CasesService } from './cases.service';
import { CaseWorkflowService } from './case-workflow.service';
import { ProsecutionApprovalService } from './prosecution-approval.service';
import { CaseEvidenceService } from './case-evidence.service';

@Module({
  controllers: [CasesController],
  providers: [
    CasesService,
    CaseWorkflowService,
    ProsecutionApprovalService,
    CaseEvidenceService,
  ],
  exports: [CasesService],
})
export class CasesModule {}
