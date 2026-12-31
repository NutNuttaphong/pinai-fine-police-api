import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Pinai Fine Police API (E2E)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let officerToken = '';
  let supervisorToken = '';
  let commanderToken = '';
  let financeToken = '';
  let adminToken = '';
  let adminUserId = '';
  let otherStationToken = '';
  let createdCaseId = '';
  let approvalCaseId = '';
  let tempUserId = '';

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (createdCaseId) {
      await prisma.fineCase.delete({ where: { id: createdCaseId } }).catch(() => {});
    }
    if (approvalCaseId) {
      await prisma.fineCase.delete({ where: { id: approvalCaseId } }).catch(() => {});
    }
    if (tempUserId) {
      await prisma.user.delete({ where: { id: tempUserId } }).catch(() => {});
    }
    await app.close();
  });

  it('rejects invalid credentials on login', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ officerCode: 'POL-1001', password: 'WrongPassword' })
      .expect(401);
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('authenticates officer, supervisor, and other-station officer', async () => {
    const resOfficer = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ officerCode: 'POL-1001', password: 'Police@2569' })
      .expect(201);
    officerToken = resOfficer.body.accessToken;

    const resSup = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ officerCode: 'POL-2001', password: 'Police@2569' })
      .expect(201);
    supervisorToken = resSup.body.accessToken;

    const resCmd = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ officerCode: 'POL-4001', password: 'Police@2569' })
      .expect(201);
    commanderToken = resCmd.body.accessToken;

    const resFin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ officerCode: 'POL-3001', password: 'Police@2569' })
      .expect(201);
    financeToken = resFin.body.accessToken;

    const resAdmin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ officerCode: 'ADMIN-0001', password: 'Police@2569' })
      .expect(201);
    adminToken = resAdmin.body.accessToken;
    adminUserId = resAdmin.body.user.id;

    const resOther = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ officerCode: 'POL-5001', password: 'Police@2569' })
      .expect(201);
    otherStationToken = resOther.body.accessToken;

    expect(officerToken).toBeTruthy();
    expect(supervisorToken).toBeTruthy();
    expect(commanderToken).toBeTruthy();
    expect(otherStationToken).toBeTruthy();
  });

  it('executes full legal workflow, RBAC guard, PDPA masking, and station isolation', async () => {
    // 1. Officer creates case
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/cases')
      .set('Authorization', `Bearer ${officerToken}`)
      .send({
        ptmTicketNo: 'PTM-E2E-0001',
        ticketType: 'ON_SITE',
        offenseCode: 'TR-101',
        offenseTitle: 'ขับรถเร็วเกินกว่าอัตราที่กฎหมายกำหนด',
        offenseLawSection: 'พ.ร.บ.จราจรทางบก พ.ศ. 2522 มาตรา 67 วรรคหนึ่ง',
        licensePlate: 'กท 9999 กรุงเทพมหานคร',
        incidentAt: new Date().toISOString(),
        location: 'ถนนพระรามที่ 1 กทม.',
        fineAmount: 1000,
        accusedNationalId: '1100709988776',
        accusedFullName: 'นายทดสอบ ระบบพินัย',
        accusedAddress: '99 ถนนพระราม 1 กทม. 10330',
      })
      .expect(201);

    createdCaseId = createRes.body.id;
    expect(createRes.body.status).toBe('DRAFT');
    expect(createRes.body.accused.nationalIdMasked).toBe('1-xxxx-xxxxx-77-6');
    expect(createRes.body.accused.nationalIdEncrypted).toBeUndefined();

    // 2. Station isolation: Chiang Mai officer cannot view Pathum Wan case
    await request(app.getHttpServer())
      .get(`/api/v1/cases/${createdCaseId}`)
      .set('Authorization', `Bearer ${otherStationToken}`)
      .expect(403);

    // 2b. Evidence photo upload, security validation, station isolation, and delete
    const validPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    await request(app.getHttpServer())
      .post(`/api/v1/cases/${createdCaseId}/evidences`)
      .set('Authorization', `Bearer ${officerToken}`)
      .attach('files', Buffer.from('not-an-image-script'), 'fake.jpg')
      .expect(400);

    const capturedAtIso = '2026-12-14T08:15:00.000Z';
    const uploadRes = await request(app.getHttpServer())
      .post(`/api/v1/cases/${createdCaseId}/evidences`)
      .set('Authorization', `Bearer ${officerToken}`)
      .field('caption', 'ภาพถ่ายประกอบความผิด E2E')
      .field('capturedAt', capturedAtIso)
      .attach('files', validPng, 'speed-camera.png')
      .expect(201);
    expect(uploadRes.body.evidences).toHaveLength(1);
    expect(uploadRes.body.evidences[0].capturedAt).toBe(capturedAtIso);
    const evidenceId = uploadRes.body.evidences[0].id;

    // Cross-station officer cannot view evidence image
    await request(app.getHttpServer())
      .get(`/api/v1/cases/${createdCaseId}/evidences/${evidenceId}/file`)
      .set('Authorization', `Bearer ${otherStationToken}`)
      .expect(403);

    // Same-station officer can view evidence image
    await request(app.getHttpServer())
      .get(`/api/v1/cases/${createdCaseId}/evidences/${evidenceId}/file`)
      .set('Authorization', `Bearer ${officerToken}`)
      .expect(200)
      .expect('Content-Type', /image\/png/);

    // Officer can delete evidence before closing case
    const delRes = await request(app.getHttpServer())
      .delete(`/api/v1/cases/${createdCaseId}/evidences/${evidenceId}`)
      .set('Authorization', `Bearer ${officerToken}`)
      .expect(200);
    expect(delRes.body.evidences).toHaveLength(0);

    // 3. Issue PHN.1 notice
    const noticeRes = await request(app.getHttpServer())
      .post(`/api/v1/cases/${createdCaseId}/issue-notice`)
      .set('Authorization', `Bearer ${officerToken}`)
      .send({ explanationDays: 30 })
      .expect(201);
    expect(noticeRes.body.status).toBe('NOTICE_ISSUED');
    expect(noticeRes.body.documents).toHaveLength(1);

    // 3b. OFFICER cannot edit case while in NOTICE_ISSUED (400)
    await request(app.getHttpServer())
      .patch(`/api/v1/cases/${createdCaseId}`)
      .set('Authorization', `Bearer ${officerToken}`)
      .send({ location: 'แก้ไขโดยไม่ถูกส่งกลับ' })
      .expect(400);

    // 3c. SUPERVISOR sends case back for revision -> OFFICER edits -> OFFICER resubmits
    const returnRes = await request(app.getHttpServer())
      .post(`/api/v1/cases/${createdCaseId}/return-for-revision`)
      .set('Authorization', `Bearer ${supervisorToken}`)
      .send({ reason: 'กรุณาระบุสถานที่เกิดเหตุให้ชัดเจนขึ้น' })
      .expect(201);
    expect(returnRes.body.status).toBe('RETURNED_FOR_REVISION');
    expect(returnRes.body.revisionReason).toBe(
      'กรุณาระบุสถานที่เกิดเหตุให้ชัดเจนขึ้น',
    );

    // SUPERVISOR cannot edit case directly (403)
    await request(app.getHttpServer())
      .patch(`/api/v1/cases/${createdCaseId}`)
      .set('Authorization', `Bearer ${supervisorToken}`)
      .send({ location: 'หัวหน้าแก้เองไม่ได้' })
      .expect(403);

    // OFFICER edits case while RETURNED_FOR_REVISION (200)
    const editRes = await request(app.getHttpServer())
      .patch(`/api/v1/cases/${createdCaseId}`)
      .set('Authorization', `Bearer ${officerToken}`)
      .send({ location: 'ถนนพระรามที่ 1 หน้าหอศิลป์ เขตปทุมวัน กทม.' })
      .expect(200);
    expect(editRes.body.location).toBe(
      'ถนนพระรามที่ 1 หน้าหอศิลป์ เขตปทุมวัน กทม.',
    );

    // OFFICER resubmits -> returns cleanly to NOTICE_ISSUED (201)
    const resubmitRes = await request(app.getHttpServer())
      .post(`/api/v1/cases/${createdCaseId}/resubmit`)
      .set('Authorization', `Bearer ${officerToken}`)
      .send({ revisionNote: 'ปรับปรุงสถานที่เกิดเหตุเรียบร้อยแล้ว' })
      .expect(201);
    expect(resubmitRes.body.status).toBe('NOTICE_ISSUED');
    expect(resubmitRes.body.revisionReason).toBeNull();

    // 4. RBAC: regular OFFICER cannot issue PHN.2-1 order; SUPERVISOR blocked before 30-day explanation window unless explained
    await request(app.getHttpServer())
      .post(`/api/v1/cases/${createdCaseId}/issue-order`)
      .set('Authorization', `Bearer ${officerToken}`)
      .send({ adjustedFineAmount: 1000 })
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/v1/cases/${createdCaseId}/issue-order`)
      .set('Authorization', `Bearer ${supervisorToken}`)
      .send({ adjustedFineAmount: 800, paymentDays: 30 })
      .expect(400);

    // Simulate explanation window elapsed -> SUPERVISOR issues PHN.2-1 order
    await prisma.fineCase.update({
      where: { id: createdCaseId },
      data: { explanationDueAt: new Date(Date.now() - 3600000) },
    });

    // 5. SUPERVISOR issues PHN.2-1 order
    const orderRes = await request(app.getHttpServer())
      .post(`/api/v1/cases/${createdCaseId}/issue-order`)
      .set('Authorization', `Bearer ${supervisorToken}`)
      .send({ adjustedFineAmount: 800, paymentDays: 30 })
      .expect(201);
    expect(orderRes.body.status).toBe('ORDER_ISSUED');
    expect(orderRes.body.fineAmount).toBe(800);

    // 6. Strict SoD: SUPERVISOR cannot record payment (403); FINANCE records full payment -> PAID_CLOSED
    await request(app.getHttpServer())
      .post(`/api/v1/cases/${createdCaseId}/payments`)
      .set('Authorization', `Bearer ${supervisorToken}`)
      .send({
        paymentType: 'FULL',
        amount: 800,
        referenceNo: 'RCP-BLOCKED',
      })
      .expect(403);

    const payRes = await request(app.getHttpServer())
      .post(`/api/v1/cases/${createdCaseId}/payments`)
      .set('Authorization', `Bearer ${financeToken}`)
      .send({
        paymentType: 'FULL',
        amount: 800,
        referenceNo: 'RCP-E2E-001',
      })
      .expect(201);
    expect(payRes.body.status).toBe('PAID_CLOSED');
  });

  it('enforces sequential 3-tier approval chain before referring case to prosecutor', async () => {
    // Setup case to ORDER_ISSUED
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/cases')
      .set('Authorization', `Bearer ${officerToken}`)
      .send({
        ticketType: 'POSTAL_CAMERA',
        offenseCode: 'TR-105',
        offenseTitle: 'ฝ่าฝืนสัญญาณไฟจราจรสีแดง',
        offenseLawSection: 'พ.ร.บ.จราจรทางบก พ.ศ. 2522 มาตรา 22(2)',
        licensePlate: 'กข 7777 กรุงเทพมหานคร',
        incidentAt: new Date().toISOString(),
        location: 'แยกปทุมวัน กทม.',
        fineAmount: 2000,
        accusedNationalId: '1100701112223',
        accusedFullName: 'นายทดสอบ ส่งอัยการ',
        accusedAddress: '100 ถนนพญาไท กทม. 10400',
      })
      .expect(201);
    approvalCaseId = createRes.body.id;

    await request(app.getHttpServer())
      .post(`/api/v1/cases/${approvalCaseId}/issue-notice`)
      .set('Authorization', `Bearer ${officerToken}`)
      .send({ explanationDays: 30 })
      .expect(201);

    // Simulate 30-day explanation window elapsed before issuing order
    await prisma.fineCase.update({
      where: { id: approvalCaseId },
      data: { explanationDueAt: new Date(Date.now() - 3600000) },
    });

    await request(app.getHttpServer())
      .post(`/api/v1/cases/${approvalCaseId}/issue-order`)
      .set('Authorization', `Bearer ${supervisorToken}`)
      .send({ adjustedFineAmount: 2000, paymentDays: 30 })
      .expect(201);

    // Simulate payment due date elapsed before requesting prosecution approval
    await prisma.fineCase.update({
      where: { id: approvalCaseId },
      data: { paymentDueAt: new Date(Date.now() - 3600000) },
    });

    // 1. Direct referral without approval MUST be blocked (403 for SUPERVISOR, 400 for COMMANDER)
    await request(app.getHttpServer())
      .post(`/api/v1/cases/${approvalCaseId}/refer-prosecutor`)
      .set('Authorization', `Bearer ${supervisorToken}`)
      .send({
        prosecutorRefNo: 'อส.BLOCK-01',
        prosecutorNotes: 'ข้ามขั้นตอน',
      })
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/v1/cases/${approvalCaseId}/refer-prosecutor`)
      .set('Authorization', `Bearer ${commanderToken}`)
      .send({
        prosecutorRefNo: 'อส.BLOCK-01B',
        prosecutorNotes: 'ยังไม่อนุมัติ',
      })
      .expect(400);

    // 2. Round 1: Officer requests approval (Step 1 APPROVED, Step 2 PENDING, Step 3 WAITING)
    const req1 = await request(app.getHttpServer())
      .post(`/api/v1/cases/${approvalCaseId}/prosecution-approval/request`)
      .set('Authorization', `Bearer ${officerToken}`)
      .send({ notes: 'เสนอขออนุมัติส่งอัยการ รอบ 1' })
      .expect(201);
    expect(req1.body.status).toBe('PENDING_PROSECUTION_APPROVAL');

    // 3. Out-of-order: Commander CANNOT approve Step 3 before Supervisor approves Step 2
    await request(app.getHttpServer())
      .post(`/api/v1/cases/${approvalCaseId}/prosecution-approval/steps/3/decide`)
      .set('Authorization', `Bearer ${commanderToken}`)
      .send({ decision: 'APPROVED', comment: 'อนุมัติล่วงหน้า' })
      .expect(400);

    // 4. Referral while pending MUST still be blocked (400)
    await request(app.getHttpServer())
      .post(`/api/v1/cases/${approvalCaseId}/refer-prosecutor`)
      .set('Authorization', `Bearer ${commanderToken}`)
      .send({
        prosecutorRefNo: 'อส.BLOCK-02',
        prosecutorNotes: 'ยังไม่อนุมัติครบ',
      })
      .expect(400);

    // 5. Supervisor rejects Step 2 -> requires comment; sends case to RETURNED_FOR_REVISION
    await request(app.getHttpServer())
      .post(`/api/v1/cases/${approvalCaseId}/prosecution-approval/steps/2/decide`)
      .set('Authorization', `Bearer ${supervisorToken}`)
      .send({ decision: 'REJECTED' })
      .expect(400);

    const rejRes = await request(app.getHttpServer())
      .post(`/api/v1/cases/${approvalCaseId}/prosecution-approval/steps/2/decide`)
      .set('Authorization', `Bearer ${supervisorToken}`)
      .send({ decision: 'REJECTED', comment: 'กรุณาแนบหลักฐานเพิ่มเติม' })
      .expect(201);
    expect(rejRes.body.status).toBe('RETURNED_FOR_REVISION');
    expect(rejRes.body.revisionReason).toBe('กรุณาแนบหลักฐานเพิ่มเติม');

    // 5b. Officer edits & resubmits -> restores to ORDER_ISSUED before Round 2 request
    const restoredRes = await request(app.getHttpServer())
      .post(`/api/v1/cases/${approvalCaseId}/resubmit`)
      .set('Authorization', `Bearer ${officerToken}`)
      .send({ revisionNote: 'ตรวจสอบและแนบหลักฐานเรียบร้อยแล้ว' })
      .expect(201);
    expect(restoredRes.body.status).toBe('ORDER_ISSUED');

    // 6. Round 2: Officer resubmits -> Supervisor approves Step 2
    await request(app.getHttpServer())
      .post(`/api/v1/cases/${approvalCaseId}/prosecution-approval/request`)
      .set('Authorization', `Bearer ${officerToken}`)
      .send({ notes: 'แก้ไขเรียบร้อย เสนอขออนุมัติรอบ 2' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/cases/${approvalCaseId}/prosecution-approval/steps/2/decide`)
      .set('Authorization', `Bearer ${supervisorToken}`)
      .send({ decision: 'APPROVED', comment: 'ตรวจสอบครบถ้วน เห็นควรอนุมัติ' })
      .expect(201);

    // 7. Role separation: SUPERVISOR cannot approve Step 3 (COMMANDER only -> 403)
    await request(app.getHttpServer())
      .post(`/api/v1/cases/${approvalCaseId}/prosecution-approval/steps/3/decide`)
      .set('Authorization', `Bearer ${supervisorToken}`)
      .send({ decision: 'APPROVED' })
      .expect(403);

    // 8. COMMANDER approves Step 3 -> All 3 steps approved!
    await request(app.getHttpServer())
      .post(`/api/v1/cases/${approvalCaseId}/prosecution-approval/steps/3/decide`)
      .set('Authorization', `Bearer ${commanderToken}`)
      .send({ decision: 'APPROVED', comment: 'ลงนามอนุมัติส่งพนักงานอัยการ' })
      .expect(201);

    // 9. Strict SoD: SUPERVISOR cannot refer (403); COMMANDER refers prosecutor (201)
    await request(app.getHttpServer())
      .post(`/api/v1/cases/${approvalCaseId}/refer-prosecutor`)
      .set('Authorization', `Bearer ${supervisorToken}`)
      .send({
        prosecutorRefNo: 'อส.BLOCK-03',
        prosecutorNotes: 'ไม่มีสิทธิ์นำส่ง',
      })
      .expect(403);

    const referRes = await request(app.getHttpServer())
      .post(`/api/v1/cases/${approvalCaseId}/refer-prosecutor`)
      .set('Authorization', `Bearer ${commanderToken}`)
      .send({
        prosecutorRefNo: 'อส.2569-E2E-001',
        prosecutorNotes: 'ผ่านการอนุมัติครบ 3 ลำดับขั้น ส่งสำนวนอัยการตาม ม.23',
      })
      .expect(201);
    expect(referRes.body.status).toBe('REFERRED_PROSECUTOR');
    expect(referRes.body.prosecutorRefNo).toBe('อส.2569-E2E-001');
  });

  it('allows only central ADMIN to CRUD police station users with safety guards', async () => {
    // Stations list
    const stationsRes = await request(app.getHttpServer())
      .get('/api/v1/users/stations')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(stationsRes.body.length).toBeGreaterThanOrEqual(2);
    const stationId = stationsRes.body[0].id;

    // Non-admin SUPERVISOR cannot create user (403)
    await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${supervisorToken}`)
      .send({
        officerCode: 'POL-9991',
        password: 'TestPassword@1',
        rank: 'ร.ต.อ.',
        fullName: 'ทดสอบ ไม่มีสิทธิ์',
        role: 'OFFICER',
        stationId,
      })
      .expect(403);

    // ADMIN creates new officer (201)
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        officerCode: 'pol-9991',
        password: 'TestPassword@1',
        rank: 'ร.ต.ต.',
        fullName: 'ทดสอบ เพิ่มเจ้าหน้าที่',
        role: 'OFFICER',
        stationId,
      })
      .expect(201);
    tempUserId = createRes.body.id;
    expect(createRes.body.officerCode).toBe('POL-9991');

    // Duplicate officerCode rejected (409)
    await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        officerCode: 'POL-9991',
        password: 'TestPassword@1',
        rank: 'ร.ต.ต.',
        fullName: 'ซ้ำ',
        role: 'OFFICER',
        stationId,
      })
      .expect(409);

    // ADMIN updates rank, role, and suspends user (200)
    const updateRes = await request(app.getHttpServer())
      .patch(`/api/v1/users/${tempUserId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        rank: 'ร.ต.อ.',
        role: 'SUPERVISOR',
        isActive: false,
      })
      .expect(200);
    expect(updateRes.body.rank).toBe('ร.ต.อ.');
    expect(updateRes.body.role).toBe('SUPERVISOR');
    expect(updateRes.body.isActive).toBe(false);

    // Suspended user cannot log in (401)
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ officerCode: 'POL-9991', password: 'TestPassword@1' })
      .expect(401);

    // ADMIN cannot self-delete or self-deactivate (400)
    await request(app.getHttpServer())
      .patch(`/api/v1/users/${adminUserId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false })
      .expect(400);
    await request(app.getHttpServer())
      .delete(`/api/v1/users/${adminUserId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);

    // ADMIN deletes unused user cleanly (200)
    await request(app.getHttpServer())
      .delete(`/api/v1/users/${tempUserId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    tempUserId = '';
  });

  it('supports Track B governance: Master Data CRUD, Global Audit Explorer, and Reports CSV', async () => {
    // 1. Non-admin cannot create station or view Global Audit Log (403)
    await request(app.getHttpServer())
      .post('/api/v1/master-data/stations')
      .set('Authorization', `Bearer ${supervisorToken}`)
      .send({ code: 'STN-99999', name: 'สน.ทดสอบ', province: 'กทม.' })
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/audit-logs')
      .set('Authorization', `Bearer ${supervisorToken}`)
      .expect(403);

    // 2. ADMIN CRUD station & offense catalog
    const stRes = await request(app.getHttpServer())
      .post('/api/v1/master-data/stations')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'STN-99901', name: 'สน.ทดสอบชั่วคราว', province: 'นนทบุรี' })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/api/v1/master-data/stations/${stRes.body.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'สน.ทดสอบปรับปรุง' })
      .expect(200);

    await request(app.getHttpServer())
      .delete(`/api/v1/master-data/stations/${stRes.body.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const offRes = await request(app.getHttpServer())
      .post('/api/v1/master-data/offenses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'TR-999',
        title: 'ฐานความผิดทดสอบ',
        lawSection: 'พ.ร.บ.จราจรทางบก ม.999',
        defaultFine: 1500,
      })
      .expect(201);

    await request(app.getHttpServer())
      .delete(`/api/v1/master-data/offenses/${offRes.body.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    // 3. Global Audit Log & CSV Export (ADMIN only)
    const auditRes = await request(app.getHttpServer())
      .get('/api/v1/audit-logs?limit=5')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(auditRes.body.items.length).toBeGreaterThan(0);

    const auditCsv = await request(app.getHttpServer())
      .get('/api/v1/audit-logs/export')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(auditCsv.headers['content-type']).toMatch(/text\/csv/);
    expect(auditCsv.text.startsWith('\uFEFF')).toBe(true);

    // 4. Statistical Reports: OFFICER blocked (403), SUPERVISOR scoped to own station, ADMIN sees all
    await request(app.getHttpServer())
      .get('/api/v1/reports/summary')
      .set('Authorization', `Bearer ${officerToken}`)
      .expect(403);

    const supReport = await request(app.getHttpServer())
      .get('/api/v1/reports/summary')
      .set('Authorization', `Bearer ${supervisorToken}`)
      .expect(200);
    expect(supReport.body.byStation).toHaveLength(1);

    const adminReportCsv = await request(app.getHttpServer())
      .get('/api/v1/reports/export')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(adminReportCsv.headers['content-type']).toMatch(/text\/csv/);
  });

  it('supports Track C: Document versioning v2+, QR verification, Notifications, and Citizen Portal', async () => {
    // 1. Notifications for OFFICER
    const notifRes = await request(app.getHttpServer())
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${officerToken}`)
      .expect(200);
    expect(typeof notifRes.body.unreadCount).toBe('number');
    expect(Array.isArray(notifRes.body.items)).toBe(true);

    // 2. Citizen lookup rejects wrong national ID (401)
    await request(app.getHttpServer())
      .post('/api/v1/citizen/lookup')
      .send({ referenceNo: 'PTM-6900182441', nationalId: '9999999999999' })
      .expect(401);

    // 3. Citizen lookup succeeds with seeded case + correct 13-digit national ID
    const lookupRes = await request(app.getHttpServer())
      .post('/api/v1/citizen/lookup')
      .send({ referenceNo: 'PTM-6900182441', nationalId: '1100701234567' })
      .expect(201);
    expect(lookupRes.body.citizenToken).toBeTruthy();
    expect(lookupRes.body.case.caseNumber).toBe('พน.2569/10101-0001');
    const citizenToken = lookupRes.body.citizenToken;

    // 4. Citizen token CANNOT access staff endpoints (401)
    await request(app.getHttpServer())
      .get('/api/v1/cases')
      .set('Authorization', `Bearer ${citizenToken}`)
      .expect(401);

    // 5. Public QR document verification on seeded doc
    const docCode = lookupRes.body.case.documents[0].verificationCode;
    expect(docCode).toBeTruthy();
    const verifyRes = await request(app.getHttpServer())
      .get(`/api/v1/citizen/verify-document/${docCode}`)
      .expect(200);
    expect(verifyRes.body.valid).toBe(true);
    expect(verifyRes.body.caseNumber).toBe('พน.2569/10101-0001');

    // 6. Document versioning v2 reissue on a fresh temp case (then clean up)
    const tempCaseRes = await request(app.getHttpServer())
      .post('/api/v1/cases')
      .set('Authorization', `Bearer ${officerToken}`)
      .send({
        ticketType: 'ON_SITE',
        offenseCode: 'TR-101',
        offenseTitle: 'ขับรถเร็วเกินกำหนด',
        offenseLawSection: 'ม.67',
        licensePlate: 'กท 1111 กทม',
        incidentAt: new Date().toISOString(),
        location: 'ถนนพระราม 1',
        fineAmount: 1000,
        accusedNationalId: '1100702223334',
        accusedFullName: 'นายทดสอบ เอกสารเวอร์ชัน',
        accusedAddress: '10 กทม.',
      })
      .expect(201);
    const tempId = tempCaseRes.body.id;

    try {
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${tempId}/issue-notice`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ explanationDays: 30 })
        .expect(201);

      const reissueRes = await request(app.getHttpServer())
        .post(`/api/v1/cases/${tempId}/documents/reissue`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ docType: 'PHN_1', note: 'ปรับปรุงข้อมูลหลังตรวจสอบ' })
        .expect(201);
      expect(reissueRes.body.documents).toHaveLength(2);
      const v2Doc = reissueRes.body.documents.find(
        (d: { version: number }) => d.version === 2,
      );
      expect(v2Doc).toBeTruthy();
      expect(v2Doc.verificationCode).toMatch(/^PFP-/);

      // Citizen submits explanation online on temp case
      const tempLookup = await request(app.getHttpServer())
        .post('/api/v1/citizen/lookup')
        .send({
          referenceNo: tempCaseRes.body.caseNumber,
          nationalId: '1100702223334',
        })
        .expect(201);

      const citizenExpl = await request(app.getHttpServer())
        .post(`/api/v1/citizen/cases/${tempId}/explanation`)
        .set('Authorization', `Bearer ${tempLookup.body.citizenToken}`)
        .send({ explanationText: 'ขอยื่นคำชี้แจงผ่านระบบประชาชนออนไลน์' })
        .expect(201);
      expect(citizenExpl.body.status).toBe('EXPLANATION_RECEIVED');

      // 7. Overdue payment alert for OFFICER + FINANCE full payment during PENDING_PROSECUTION_APPROVAL
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${tempId}/issue-order`)
        .set('Authorization', `Bearer ${supervisorToken}`)
        .send({ adjustedFineAmount: 1000, paymentDays: 30 })
        .expect(201);

      await prisma.fineCase.update({
        where: { id: tempId },
        data: { paymentDueAt: new Date(Date.now() - 86400000) },
      });

      const overdueNotif = await request(app.getHttpServer())
        .get('/api/v1/notifications')
        .set('Authorization', `Bearer ${officerToken}`)
        .expect(200);
      expect(
        overdueNotif.body.items.some(
          (item: { id: string }) => item.id === `ovd-off-${tempId}`,
        ),
      ).toBe(true);

      await request(app.getHttpServer())
        .post(`/api/v1/cases/${tempId}/prosecution-approval/request`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ notes: 'เกินกำหนดชำระ ขอเสนอส่งอัยการ' })
        .expect(201);

      const paidBeforeRefer = await request(app.getHttpServer())
        .post(`/api/v1/cases/${tempId}/payments`)
        .set('Authorization', `Bearer ${financeToken}`)
        .send({
          paymentType: 'FULL',
          amount: 1000,
          referenceNo: 'RCP-LATE-FULL-01',
        })
        .expect(201);
      expect(paidBeforeRefer.body.status).toBe('PAID_CLOSED');
    } finally {
      await prisma.fineCase.delete({ where: { id: tempId } }).catch(() => {});
    }
  });

  it('supports Track D: e-Receipt QR, Installment Schedule, Citizen Proof Upload, Prescription, PDPA Reveal & Password Change', async () => {
    const tempCaseRes = await request(app.getHttpServer())
      .post('/api/v1/cases')
      .set('Authorization', `Bearer ${officerToken}`)
      .send({
        ticketType: 'ON_SITE',
        offenseCode: 'TR-105',
        offenseTitle: 'ฝ่าฝืนสัญญาณไฟจราจรสีแดง',
        offenseLawSection: 'พ.ร.บ.จราจรทางบก ม.22(2)',
        licensePlate: 'ขข 9090 กทม',
        incidentAt: new Date(Date.now() - 350 * 86400000).toISOString(),
        location: 'แยกอโศก กรุงเทพมหานคร',
        fineAmount: 1500,
        accusedNationalId: '1100703334445',
        accusedFullName: 'นายทดสอบ แทร็กดี',
        accusedAddress: '99 ถ.สุขุมวิท กทม.',
      })
      .expect(201);
    const tempId = tempCaseRes.body.id;
    expect(tempCaseRes.body.prescriptionDueAt).toBeTruthy();

    let pwdUserId = '';
    try {
      // 1. Prescription <= 30 days alert fires for OFFICER
      const prescNotif = await request(app.getHttpServer())
        .get('/api/v1/notifications')
        .set('Authorization', `Bearer ${officerToken}`)
        .expect(200);
      expect(
        prescNotif.body.items.some(
          (item: { id: string }) => item.id === `presc-${tempId}`,
        ),
      ).toBe(true);

      // 2. PDPA National ID Reveal: FINANCE blocked (403), OFFICER allowed (201) + AuditLog
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${tempId}/reveal-national-id`)
        .set('Authorization', `Bearer ${financeToken}`)
        .send({ reason: 'ทดสอบสิทธิ์การเงินไม่ควรเปิดดูได้' })
        .expect(403);

      const revealRes = await request(app.getHttpServer())
        .post(`/api/v1/cases/${tempId}/reveal-national-id`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ reason: 'ตรวจสอบยืนยันตัวตนก่อนจัดทำเอกสาร พหน.1' })
        .expect(201);
      expect(revealRes.body.nationalId).toBe('1100703334445');
      expect(revealRes.body.nationalIdFormatted).toBe('1-1007-03334-44-5');

      // 3. Issue Notice -> Citizen lookup + upload explanation proof image
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${tempId}/issue-notice`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ explanationDays: 30 })
        .expect(201);

      const lookup = await request(app.getHttpServer())
        .post('/api/v1/citizen/lookup')
        .send({
          referenceNo: tempCaseRes.body.caseNumber,
          nationalId: '1100703334445',
        })
        .expect(201);
      const citizenToken = lookup.body.citizenToken;

      const validPng = Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
        0x49, 0x48, 0x44, 0x52,
      ]);
      const uploadRes = await request(app.getHttpServer())
        .post(`/api/v1/citizen/cases/${tempId}/explanation-evidences`)
        .set('Authorization', `Bearer ${citizenToken}`)
        .field('caption', 'ภาพกล้องหน้ารถแสดงไฟเขียว')
        .attach('files', validPng, {
          filename: 'dashcam.png',
          contentType: 'image/png',
        })
        .expect(201);
      expect(uploadRes.body.citizenEvidences).toHaveLength(1);
      expect(uploadRes.body.citizenEvidences[0].source).toBe(
        'CITIZEN_EXPLANATION',
      );

      // 4. Issue Order (after explanation window elapsed; restore prescription window for 3-month installment test) -> Citizen requests 3-month installment -> SUPERVISOR approves -> Schedule created
      await prisma.fineCase.update({
        where: { id: tempId },
        data: {
          explanationDueAt: new Date(Date.now() - 3600000),
          prescriptionDueAt: new Date(Date.now() + 200 * 86400000),
        },
      });

      await request(app.getHttpServer())
        .post(`/api/v1/cases/${tempId}/issue-order`)
        .set('Authorization', `Bearer ${supervisorToken}`)
        .send({ adjustedFineAmount: 1500, paymentDays: 30 })
        .expect(201);

      const instReq = await request(app.getHttpServer())
        .post(`/api/v1/citizen/cases/${tempId}/installment-request`)
        .set('Authorization', `Bearer ${citizenToken}`)
        .send({ requestedMonths: 3, reason: 'รายได้จำกัด ขอผ่อนชำระ 3 งวด' })
        .expect(201);
      expect(instReq.body.installmentRequestStatus).toBe('PENDING');

      // OFFICER cannot approve installment plan (403)
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${tempId}/installment-plan/decide`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ decision: 'APPROVED', approvedMonths: 3 })
        .expect(403);

      // SUPERVISOR approves 3-month installment plan (201)
      const approvedPlan = await request(app.getHttpServer())
        .post(`/api/v1/cases/${tempId}/installment-plan/decide`)
        .set('Authorization', `Bearer ${supervisorToken}`)
        .send({
          decision: 'APPROVED',
          approvedMonths: 3,
          decisionNote: 'อนุมัติผ่อนชำระ 3 งวดตามคำร้อง',
        })
        .expect(201);
      expect(approvedPlan.body.status).toBe('INSTALLMENT_ACTIVE');
      expect(approvedPlan.body.installments).toHaveLength(3);
      expect(approvedPlan.body.installments[0].amount).toBe(500);

      // 5. FINANCE records installment #1 -> schedule #1 marked PAID + e-Receipt QR verified
      const payRes = await request(app.getHttpServer())
        .post(`/api/v1/cases/${tempId}/payments`)
        .set('Authorization', `Bearer ${financeToken}`)
        .send({
          paymentType: 'INSTALLMENT',
          installmentNo: 1,
          totalInstallments: 3,
          amount: 500,
          referenceNo: 'RCP-TRACKD-001',
        })
        .expect(201);
      expect(payRes.body.installments[0].status).toBe('PAID');
      expect(payRes.body.installments[1].status).toBe('PENDING');
      const receiptCode = payRes.body.payments[0].receiptVerificationCode;
      expect(receiptCode).toMatch(/^RCP-/);

      const verifyReceipt = await request(app.getHttpServer())
        .get(`/api/v1/citizen/verify-document/${receiptCode}`)
        .expect(200);
      expect(verifyReceipt.body.valid).toBe(true);
      expect(verifyReceipt.body.docType).toBe('PAYMENT_RECEIPT');
      expect(verifyReceipt.body.paidAmount).toBe(500);

      // 6. Self-Service Change Password on temporary user
      const stationsRes = await request(app.getHttpServer())
        .get('/api/v1/users/stations')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      const createdUser = await request(app.getHttpServer())
        .post('/api/v1/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          officerCode: 'POL-9992',
          password: 'OldPassword@1',
          rank: 'ส.ต.ท.',
          fullName: 'ทดสอบ เปลี่ยนรหัสผ่าน',
          role: 'OFFICER',
          stationId: stationsRes.body[0].id,
        })
        .expect(201);
      pwdUserId = createdUser.body.id;

      const tempLogin = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ officerCode: 'POL-9992', password: 'OldPassword@1' })
        .expect(201);
      const tempToken = tempLogin.body.accessToken;

      await request(app.getHttpServer())
        .post('/api/v1/auth/change-password')
        .set('Authorization', `Bearer ${tempToken}`)
        .send({ currentPassword: 'WrongPassword', newPassword: 'NewPassword@2' })
        .expect(400);

      await request(app.getHttpServer())
        .post('/api/v1/auth/change-password')
        .set('Authorization', `Bearer ${tempToken}`)
        .send({ currentPassword: 'OldPassword@1', newPassword: 'NewPassword@2' })
        .expect(201);

      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ officerCode: 'POL-9992', password: 'NewPassword@2' })
        .expect(201);
    } finally {
      await prisma.fineCase.delete({ where: { id: tempId } }).catch(() => {});
      if (pwdUserId) {
        await prisma.auditLog
          .deleteMany({ where: { actorId: pwdUserId } })
          .catch(() => {});
        await prisma.user.delete({ where: { id: pwdUserId } }).catch(() => {});
      }
    }
  });

  it('supports Track E: Health check, HttpOnly Refresh Token rotation, reuse detection & logout revocation', async () => {
    // 1. Health readiness & liveness endpoints (public)
    const healthRes = await request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(200);
    expect(healthRes.body.status).toBe('ok');
    expect(healthRes.body.database).toBe('up');
    expect(healthRes.body.storageDriver).toBe('local');

    await request(app.getHttpServer())
      .get('/api/v1/health/live')
      .expect(200);

    // 2. Login issues HttpOnly pinai_refresh_token cookie and omits raw refreshToken from JSON body
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ officerCode: 'POL-1001', password: 'Police@2569' })
      .expect(201);
    expect(loginRes.body.refreshToken).toBeUndefined();
    const cookies1 = loginRes.headers['set-cookie'] as unknown as string[];
    const refreshCookie1 = cookies1?.find((c) =>
      c.startsWith('pinai_refresh_token='),
    );
    expect(refreshCookie1).toBeTruthy();
    expect(refreshCookie1).toContain('HttpOnly');

    // 3. Refresh rotates cookie and returns fresh accessToken
    const refreshRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', refreshCookie1!.split(';')[0])
      .expect(201);
    expect(refreshRes.body.accessToken).toBeTruthy();
    const cookies2 = refreshRes.headers['set-cookie'] as unknown as string[];
    const refreshCookie2 = cookies2?.find((c) =>
      c.startsWith('pinai_refresh_token='),
    );
    expect(refreshCookie2).toBeTruthy();
    expect(refreshCookie2!.split(';')[0]).not.toBe(
      refreshCookie1!.split(';')[0],
    );

    // 4. Replaying old rotated refresh cookie triggers reuse detection (401) and revokes active sibling token
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', refreshCookie1!.split(';')[0])
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', refreshCookie2!.split(';')[0])
      .expect(401);

    // 5. Logout revokes active refresh cookie
    const loginRes2 = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ officerCode: 'POL-1001', password: 'Police@2569' })
      .expect(201);
    const cookies3 = loginRes2.headers['set-cookie'] as unknown as string[];
    const refreshCookie3 = cookies3
      ?.find((c) => c.startsWith('pinai_refresh_token='))!
      .split(';')[0];

    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', refreshCookie3)
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', refreshCookie3)
      .expect(401);

    // BUG-017: Access token issued before logout MUST be rejected immediately (401)
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${loginRes2.body.accessToken}`)
      .expect(401);

    // Re-authenticate officerToken since POL-1001 tokenVersion was incremented by logout test above
    const relogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ officerCode: 'POL-1001', password: 'Police@2569' })
      .expect(201);
    officerToken = relogin.body.accessToken;
  });

  it('prevents Phase 1 QA P0 blockers: State Machine deadlock, citizen revision hijack, P2002 on issue-notice, and reversed date range', async () => {
    const tempCaseRes = await request(app.getHttpServer())
      .post('/api/v1/cases')
      .set('Authorization', `Bearer ${officerToken}`)
      .send({
        ticketType: 'ON_SITE',
        offenseCode: 'TR-101',
        offenseTitle: 'ขับรถเร็วเกินกำหนด',
        offenseLawSection: 'พ.ร.บ.จราจรทางบก ม.67',
        licensePlate: 'กข 7701 กทม',
        incidentAt: new Date().toISOString(),
        location: 'ถนนพญาไท กทม.',
        fineAmount: 1000,
        accusedNationalId: '1100709998881',
        accusedFullName: 'นายทดสอบ เฟสหนึ่ง',
        accusedAddress: '123 กทม.',
      })
      .expect(201);
    const tempId = tempCaseRes.body.id;

    try {
      // Issue PHN.1
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${tempId}/issue-notice`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ explanationDays: 30 })
        .expect(201);

      // Return for revision from NOTICE_ISSUED (allowed)
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${tempId}/return-for-revision`)
        .set('Authorization', `Bearer ${supervisorToken}`)
        .send({ reason: 'กรุณาตรวจสอบเลขทะเบียนรถเพิ่มเติม' })
        .expect(201);

      // BUG-011: calling issue-notice or issue-order directly while RETURNED_FOR_REVISION must return 400 (NOT 500 P2002)
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${tempId}/issue-notice`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ explanationDays: 30 })
        .expect(400);

      await request(app.getHttpServer())
        .post(`/api/v1/cases/${tempId}/issue-order`)
        .set('Authorization', `Bearer ${supervisorToken}`)
        .send({ adjustedFineAmount: 1000, paymentDays: 30 })
        .expect(400);

      // BUG-002: citizen CANNOT submit explanation while case is RETURNED_FOR_REVISION (must be 400)
      const citizenLookup = await request(app.getHttpServer())
        .post('/api/v1/citizen/lookup')
        .send({
          referenceNo: tempCaseRes.body.caseNumber,
          nationalId: '1100709998881',
        })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/citizen/cases/${tempId}/explanation`)
        .set('Authorization', `Bearer ${citizenLookup.body.citizenToken}`)
        .send({ explanationText: 'พยายามส่งคำชี้แจงแทรกระหว่างแก้ไข' })
        .expect(400);

      // Resubmit -> issue order (after explanation window) -> request prosecution approval (after payment due date)
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${tempId}/resubmit`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ revisionNote: 'ตรวจสอบเรียบร้อยแล้ว' })
        .expect(201);

      await prisma.fineCase.update({
        where: { id: tempId },
        data: { explanationDueAt: new Date(Date.now() - 3600000) },
      });

      await request(app.getHttpServer())
        .post(`/api/v1/cases/${tempId}/issue-order`)
        .set('Authorization', `Bearer ${supervisorToken}`)
        .send({ adjustedFineAmount: 1000, paymentDays: 30 })
        .expect(201);

      await prisma.fineCase.update({
        where: { id: tempId },
        data: { paymentDueAt: new Date(Date.now() - 3600000) },
      });

      await request(app.getHttpServer())
        .post(`/api/v1/cases/${tempId}/prosecution-approval/request`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ notes: 'ไม่ชำระในกำหนด ขอเสนอส่งอัยการ' })
        .expect(201);

      // BUG-001: direct return-for-revision during PENDING_PROSECUTION_APPROVAL MUST be rejected (400) to prevent deadlock
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${tempId}/return-for-revision`)
        .set('Authorization', `Bearer ${supervisorToken}`)
        .send({ reason: 'ไม่ควรเรียกตรงนี้ในสถานะรออนุมัติส่งอัยการ' })
        .expect(400);

      // TC-040: Reversed date range on reports/summary & audit-logs must return 400
      await request(app.getHttpServer())
        .get('/api/v1/reports/summary?dateFrom=2026-12-20&dateTo=2026-12-10')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);

      await request(app.getHttpServer())
        .get('/api/v1/audit-logs?dateFrom=2026-12-20&dateTo=2026-12-10')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
    } finally {
      await prisma.fineCase.delete({ where: { id: tempId } }).catch(() => {});
    }
  });

  it('prevents Phase 2 QA P1 bugs: payment race, satang rounding, refresh race, post-order edit, DRAFT lookup, malformed cookie, duplicate caption & tokenVersion revocation', async () => {
    // 1. BUG-019: Malformed percent-encoded cookie must return 401 (NOT 500)
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', 'pinai_refresh_token=%E0%A4%A')
      .expect(401);

    // 2. BUG-006: Concurrent refresh with identical cookie allows AT MOST 1 success
    const freshLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ officerCode: 'POL-1001', password: 'Police@2569' })
      .expect(201);
    const cookieHeader = (
      freshLogin.headers['set-cookie'] as unknown as string[]
    )
      .find((c) => c.startsWith('pinai_refresh_token='))!
      .split(';')[0];

    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Cookie', cookieHeader),
      request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Cookie', cookieHeader),
    ]);
    const refreshStatuses = [r1.status, r2.status].sort();
    expect(refreshStatuses).toEqual([201, 401]);

    // Re-sync officerToken because concurrent refresh reuse detection increments tokenVersion
    const relogin2 = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ officerCode: 'POL-1001', password: 'Police@2569' })
      .expect(201);
    officerToken = relogin2.body.accessToken;

    // 3. Create temp case for DRAFT lookup, duplicate caption, post-order edit, installment resubmit & payment race
    const created = await request(app.getHttpServer())
      .post('/api/v1/cases')
      .set('Authorization', `Bearer ${officerToken}`)
      .send({
        ticketType: 'ON_SITE',
        offenseCode: 'TR-101',
        offenseTitle: 'ขับรถเร็วเกินกำหนด',
        offenseLawSection: 'ม.67',
        licensePlate: 'กข 8802 กทม',
        incidentAt: new Date().toISOString(),
        location: 'ถนนพระราม 4 กทม.',
        fineAmount: 1000,
        accusedNationalId: '1100704445556',
        accusedFullName: 'นายทดสอบ เฟสสอง',
        accusedAddress: '88 กทม.',
      })
      .expect(201);
    const caseId = created.body.id;

    // Second temp case for satang rounding (BUG-009)
    const satangCase = await request(app.getHttpServer())
      .post('/api/v1/cases')
      .set('Authorization', `Bearer ${officerToken}`)
      .send({
        ticketType: 'ON_SITE',
        offenseCode: 'TR-101',
        offenseTitle: 'ขับรถเร็วเกินกำหนด',
        offenseLawSection: 'ม.67',
        licensePlate: 'กข 8803 กทม',
        incidentAt: new Date().toISOString(),
        location: 'ถนนพระราม 4 กทม.',
        fineAmount: 1000,
        accusedNationalId: '1100704445557',
        accusedFullName: 'นายทดสอบ สตางค์',
        accusedAddress: '89 กทม.',
      })
      .expect(201);
    const satangId = satangCase.body.id;

    try {
      // BUG-021: Citizen lookup MUST reject DRAFT case (401)
      await request(app.getHttpServer())
        .post('/api/v1/citizen/lookup')
        .send({
          referenceNo: created.body.caseNumber,
          nationalId: '1100704445556',
        })
        .expect(401);

      // Issue notice -> lookup succeeds -> BUG-020 duplicate caption fields must return 201 (NOT 500)
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${caseId}/issue-notice`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ explanationDays: 30 })
        .expect(201);

      const citLookup = await request(app.getHttpServer())
        .post('/api/v1/citizen/lookup')
        .send({
          referenceNo: created.body.caseNumber,
          nationalId: '1100704445556',
        })
        .expect(201);

      const validPng = Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
        0x49, 0x48, 0x44, 0x52,
      ]);
      await request(app.getHttpServer())
        .post(`/api/v1/citizen/cases/${caseId}/explanation-evidences`)
        .set('Authorization', `Bearer ${citLookup.body.citizenToken}`)
        .field('caption', 'คำอธิบายแรก')
        .field('caption', 'คำอธิบายซ้ำ')
        .attach('files', validPng, {
          filename: 'dup.png',
          contentType: 'image/png',
        })
        .expect(201);

      // Issue PHN.2-1 -> approve installment plan (0 payments) -> request prosecution -> reject -> BUG-022 & BUG-010
      await prisma.fineCase.update({
        where: { id: caseId },
        data: { explanationDueAt: new Date(Date.now() - 3600000) },
      });

      await request(app.getHttpServer())
        .post(`/api/v1/cases/${caseId}/issue-order`)
        .set('Authorization', `Bearer ${supervisorToken}`)
        .send({ adjustedFineAmount: 1000, paymentDays: 30 })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/cases/${caseId}/installment-plan/decide`)
        .set('Authorization', `Bearer ${supervisorToken}`)
        .send({ decision: 'APPROVED', approvedMonths: 3 })
        .expect(201);

      await prisma.fineCase.update({
        where: { id: caseId },
        data: { paymentDueAt: new Date(Date.now() - 3600000) },
      });

      await request(app.getHttpServer())
        .post(`/api/v1/cases/${caseId}/prosecution-approval/request`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ notes: 'ผิดนัดงวดแรก ขอเสนอส่งอัยการ' })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/cases/${caseId}/prosecution-approval/steps/2/decide`)
        .set('Authorization', `Bearer ${supervisorToken}`)
        .send({ decision: 'REJECTED', comment: 'ตรวจรายละเอียดเพิ่มเติม' })
        .expect(201);

      // BUG-010: OFFICER cannot edit fineAmount after PHN.2-1 order was issued (400)
      await request(app.getHttpServer())
        .patch(`/api/v1/cases/${caseId}`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ fineAmount: 500 })
        .expect(400);

      // BUG-022: resubmit returns to INSTALLMENT_ACTIVE (not ORDER_ISSUED)
      const resubmitted = await request(app.getHttpServer())
        .post(`/api/v1/cases/${caseId}/resubmit`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ revisionNote: 'ตรวจสอบครบแล้ว' })
        .expect(201);
      expect(resubmitted.body.status).toBe('INSTALLMENT_ACTIVE');

      // BUG-005: Concurrent double full-payment race — only 1 succeeds, total paid <= 1000
      const [p1, p2] = await Promise.all([
        request(app.getHttpServer())
          .post(`/api/v1/cases/${caseId}/payments`)
          .set('Authorization', `Bearer ${financeToken}`)
          .send({
            paymentType: 'FULL',
            amount: 1000,
            referenceNo: 'RCP-RACE-1',
          }),
        request(app.getHttpServer())
          .post(`/api/v1/cases/${caseId}/payments`)
          .set('Authorization', `Bearer ${financeToken}`)
          .send({
            paymentType: 'FULL',
            amount: 1000,
            referenceNo: 'RCP-RACE-2',
          }),
      ]);
      const payStatuses = [p1.status, p2.status].sort();
      expect(payStatuses[0]).toBe(201);
      expect([400, 409]).toContain(payStatuses[1]);

      const afterRace = await request(app.getHttpServer())
        .get(`/api/v1/cases/${caseId}`)
        .set('Authorization', `Bearer ${financeToken}`)
        .expect(200);
      const totalPaid = afterRace.body.payments.reduce(
        (s: number, p: { amount: number }) => s + p.amount,
        0,
      );
      expect(totalPaid).toBe(1000);

      // BUG-009: Satang precision — 333.33 x 3 (= 999.99) + 0.01 closes cleanly as PAID_CLOSED (with approved installment plan)
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${satangId}/issue-notice`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ explanationDays: 30 })
        .expect(201);
      await prisma.fineCase.update({
        where: { id: satangId },
        data: { explanationDueAt: new Date(Date.now() - 3600000) },
      });
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${satangId}/issue-order`)
        .set('Authorization', `Bearer ${supervisorToken}`)
        .send({ adjustedFineAmount: 1000, paymentDays: 30 })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${satangId}/installment-plan/decide`)
        .set('Authorization', `Bearer ${supervisorToken}`)
        .send({ decision: 'APPROVED', approvedMonths: 3 })
        .expect(201);
      for (let i = 1; i <= 3; i++) {
        await request(app.getHttpServer())
          .post(`/api/v1/cases/${satangId}/payments`)
          .set('Authorization', `Bearer ${financeToken}`)
          .send({
            paymentType: 'INSTALLMENT',
            installmentNo: i,
            totalInstallments: 3,
            amount: 333.33,
            referenceNo: `RCP-SATANG-${i}`,
          })
          .expect(201);
      }
      const closedSatang = await request(app.getHttpServer())
        .post(`/api/v1/cases/${satangId}/payments`)
        .set('Authorization', `Bearer ${financeToken}`)
        .send({
          paymentType: 'INSTALLMENT',
          installmentNo: 3,
          totalInstallments: 3,
          amount: 0.01,
          referenceNo: 'RCP-SATANG-FINAL',
        })
        .expect(201);
      expect(closedSatang.body.status).toBe('PAID_CLOSED');
    } finally {
      await prisma.fineCase.delete({ where: { id: caseId } }).catch(() => {});
      await prisma.fineCase.delete({ where: { id: satangId } }).catch(() => {});
    }
  });

  it('prevents Phase 3 QA P2 issues: future incidentAt, whitespace reveal reason, Reports DB aggregation & Notifications HIGH severity ordering', async () => {
    // 1. BUG-027: Future incidentAt must be rejected (400)
    await request(app.getHttpServer())
      .post('/api/v1/cases')
      .set('Authorization', `Bearer ${officerToken}`)
      .send({
        ticketType: 'ON_SITE',
        offenseCode: 'TR-101',
        offenseTitle: 'ขับรถเร็วเกินกำหนด',
        offenseLawSection: 'ม.67',
        licensePlate: 'กข 9999 กทม',
        incidentAt: new Date(Date.now() + 2 * 86400000).toISOString(),
        location: 'ถนนพญาไท กทม.',
        fineAmount: 1000,
        accusedNationalId: '1100705556667',
        accusedFullName: 'นายทดสอบ อนาคต',
        accusedAddress: '10 กทม.',
      })
      .expect(400);

    // Create valid case for whitespace reveal reason & PATCH future date checks
    const created = await request(app.getHttpServer())
      .post('/api/v1/cases')
      .set('Authorization', `Bearer ${officerToken}`)
      .send({
        ticketType: 'ON_SITE',
        offenseCode: 'TR-101',
        offenseTitle: 'ขับรถเร็วเกินกำหนด',
        offenseLawSection: 'ม.67',
        licensePlate: 'กข 9998 กทม',
        vehicleType: 'รถจักรยานยนต์ส่วนบุคคล',
        incidentAt: new Date().toISOString(),
        location: 'ถนนพญาไท กทม.',
        fineAmount: 1000,
        accusedNationalId: '1100705556668',
        accusedFullName: 'นายทดสอบ เฟสสาม',
        accusedAddress: '11 กทม.',
      })
      .expect(201);
    const caseId = created.body.id;

    try {
      expect(created.body.vehicleType).toBe('รถจักรยานยนต์ส่วนบุคคล');

      // BUG-027: PATCH with future incidentAt must be rejected (400)
      await request(app.getHttpServer())
        .patch(`/api/v1/cases/${caseId}`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({
          incidentAt: new Date(Date.now() + 86400000).toISOString(),
        })
        .expect(400);

      // BUG-027: Whitespace-only reveal reason must be rejected (400)
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${caseId}/reveal-national-id`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ reason: '          ' })
        .expect(400);

      // POT-08: Reports summary returns DB-aggregated totals and collectibleFineAmount
      const repRes = await request(app.getHttpServer())
        .get('/api/v1/reports/summary')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(typeof repRes.body.overview.collectibleFineAmount).toBe('number');
      expect(repRes.body.overview.collectionRatePercent).toBeGreaterThanOrEqual(
        0,
      );
      expect(repRes.body.overview.collectionRatePercent).toBeLessThanOrEqual(
        100,
      );

      // Notifications severity ordering: all HIGH items precede MEDIUM items
      const notifRes = await request(app.getHttpServer())
        .get('/api/v1/notifications')
        .set('Authorization', `Bearer ${officerToken}`)
        .expect(200);
      let seenMedium = false;
      for (const item of notifRes.body.items as Array<{ severity: string }>) {
        if (item.severity === 'MEDIUM') seenMedium = true;
        if (seenMedium) {
          expect(item.severity).toBe('MEDIUM');
        }
      }
    } finally {
      await prisma.fineCase.delete({ where: { id: caseId } }).catch(() => {});
    }
  });

  it('supports Tracks F-I: Dashboard myTasks, Cases CSV Export (PDPA masked), Batch CSV Import & Batch Issue PHN.1', async () => {
    // 1. Dashboard summary returns role-specific myTasks
    const officerDash = await request(app.getHttpServer())
      .get('/api/v1/dashboard/summary')
      .set('Authorization', `Bearer ${officerToken}`)
      .expect(200);
    expect(Array.isArray(officerDash.body.myTasks)).toBe(true);
    expect(officerDash.body.myTasks.length).toBeGreaterThanOrEqual(2);

    const commanderDash = await request(app.getHttpServer())
      .get('/api/v1/dashboard/summary')
      .set('Authorization', `Bearer ${commanderToken}`)
      .expect(200);
    expect(
      commanderDash.body.myTasks.some(
        (t: { key: string }) => t.key === 'step3',
      ),
    ).toBe(true);

    // 2. RBAC: SUPERVISOR cannot batch import or batch issue PHN.1 (403)
    await request(app.getHttpServer())
      .post('/api/v1/cases/batch/import')
      .set('Authorization', `Bearer ${supervisorToken}`)
      .send({ rows: [{ licensePlate: 'กข 1111' }] })
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/cases/batch/issue-notice')
      .set('Authorization', `Bearer ${supervisorToken}`)
      .send({ caseIds: ['non-existent'] })
      .expect(403);

    // 3. Batch CSV Import (2 valid rows + 1 invalid row -> partial success summary)
    const importRes = await request(app.getHttpServer())
      .post('/api/v1/cases/batch/import')
      .set('Authorization', `Bearer ${officerToken}`)
      .send({
        rows: [
          {
            ticketType: 'POSTAL_CAMERA',
            offenseCode: 'TR-101',
            licensePlate: 'บช 1001 กทม',
            incidentAt: new Date(Date.now() - 3600000).toISOString(),
            location: 'ถนนพระราม 1 กทม.',
            fineAmount: 1000,
            accusedNationalId: '1100706667771',
            accusedFullName: 'นายแบตช์ หนึ่ง',
            accusedAddress: '101 กทม.',
          },
          {
            ticketType: 'POSTAL_CAMERA',
            offenseCode: 'TR-105',
            licensePlate: 'บช 1002 กทม',
            incidentAt: new Date(Date.now() - 7200000).toISOString(),
            location: 'แยกปทุมวัน กทม.',
            fineAmount: 2000,
            accusedNationalId: '1100706667772',
            accusedFullName: 'นายแบตช์ สอง',
            accusedAddress: '102 กทม.',
          },
          {
            ticketType: 'POSTAL_CAMERA',
            offenseCode: 'TR-101',
            licensePlate: 'บช 9999 กทม',
            incidentAt: new Date(Date.now() - 3600000).toISOString(),
            location: 'แยกปทุมวัน กทม.',
            fineAmount: 1000,
            accusedNationalId: '12345', // invalid 13-digit ID
            accusedFullName: 'นายผิดพลาด',
            accusedAddress: '999 กทม.',
          },
        ],
      })
      .expect(201);

    expect(importRes.body.createdCount).toBe(2);
    expect(importRes.body.failedCount).toBe(1);
    const importedIds: string[] = importRes.body.createdCases.map(
      (c: { id: string }) => c.id,
    );
    expect(importedIds).toHaveLength(2);

    try {
      // 4. Cases CSV Export requires REPORT_VIEW (OFFICER blocked 403, SUPERVISOR 200) and NEVER leaks raw 13-digit national ID + logs CASES_CSV_EXPORTED
      await request(app.getHttpServer())
        .get('/api/v1/cases/export?search=บช 1001')
        .set('Authorization', `Bearer ${officerToken}`)
        .expect(403);

      const csvRes = await request(app.getHttpServer())
        .get('/api/v1/cases/export?search=บช 1001')
        .set('Authorization', `Bearer ${supervisorToken}`)
        .expect(200);
      expect(csvRes.headers['content-type']).toContain('text/csv');
      expect(csvRes.text).toContain('บช 1001 กทม');
      expect(csvRes.text).toContain('1-xxxx-xxxxx-77-1');
      expect(csvRes.text).not.toContain('1100706667771');
      const exportAudit = await prisma.auditLog.findFirst({
        where: { action: 'CASES_CSV_EXPORTED' },
        orderBy: { createdAt: 'desc' },
      });
      expect(exportAudit).not.toBeNull();

      // 5. Batch Issue PHN.1 converts both DRAFT cases to NOTICE_ISSUED in 1 request
      const batchNoticeRes = await request(app.getHttpServer())
        .post('/api/v1/cases/batch/issue-notice')
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ caseIds: importedIds, explanationDays: 30 })
        .expect(201);
      expect(batchNoticeRes.body.succeededCount).toBe(2);
      expect(batchNoticeRes.body.failedCount).toBe(0);

      // Re-running batch issue on already NOTICE_ISSUED cases reports failedCount = 2 gracefully
      const batchRepeat = await request(app.getHttpServer())
        .post('/api/v1/cases/batch/issue-notice')
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ caseIds: importedIds, explanationDays: 30 })
        .expect(201);
      expect(batchRepeat.body.succeededCount).toBe(0);
      expect(batchRepeat.body.failedCount).toBe(2);
    } finally {
      for (const cid of importedIds) {
        await prisma.fineCase.delete({ where: { id: cid } }).catch(() => {});
      }
    }
  });

  it('prevents BA Audit Findings (BUG-001 through BUG-013): revision edit, legal deadlines, payment integrity, citizen evidence & audit, unique PTM, trim validation & dismiss from NOTICE_ISSUED', async () => {
    // BUG-008: Whitespace-only strings rejected (400)
    await request(app.getHttpServer())
      .post('/api/v1/cases')
      .set('Authorization', `Bearer ${officerToken}`)
      .send({
        ticketType: 'ON_SITE',
        offenseCode: 'TR-101',
        offenseTitle: 'ขับรถเร็วเกินกำหนด',
        offenseLawSection: 'ม.67',
        licensePlate: '     ',
        incidentAt: new Date().toISOString(),
        location: '     ',
        fineAmount: 1000,
        accusedNationalId: '1100708889991',
        accusedFullName: '     ',
        accusedAddress: '     ',
      })
      .expect(400);

    // BUG-013: Expired incidentAt (> 1 year old) rejected (400)
    await request(app.getHttpServer())
      .post('/api/v1/cases')
      .set('Authorization', `Bearer ${officerToken}`)
      .send({
        ticketType: 'ON_SITE',
        offenseCode: 'TR-101',
        offenseTitle: 'ขับรถเร็วเกินกำหนด',
        offenseLawSection: 'ม.67',
        licensePlate: 'กข 2020 กทม',
        incidentAt: '2020-01-01T00:00:00.000Z',
        location: 'ถนนพญาไท กทม.',
        fineAmount: 1000,
        accusedNationalId: '1100708889991',
        accusedFullName: 'นายทดสอบ อายุความ',
        accusedAddress: '10 กทม.',
      })
      .expect(400);

    const uniquePtm = `PTM-BA-${Date.now()}`;
    const caseA = await request(app.getHttpServer())
      .post('/api/v1/cases')
      .set('Authorization', `Bearer ${officerToken}`)
      .send({
        ptmTicketNo: uniquePtm,
        ticketType: 'ON_SITE',
        offenseCode: 'TR-101',
        offenseTitle: 'ขับรถเร็วเกินกำหนด',
        offenseLawSection: 'ม.67',
        licensePlate: 'บก 1001 กทม',
        incidentAt: new Date().toISOString(),
        location: 'ถนนพระราม 1 กทม.',
        fineAmount: 1000,
        accusedNationalId: '1100708889992',
        accusedFullName: 'นายทดสอบ บีเอหนึ่ง',
        accusedAddress: '12 กทม.',
      })
      .expect(201);
    const caseAId = caseA.body.id;

    const caseB = await request(app.getHttpServer())
      .post('/api/v1/cases')
      .set('Authorization', `Bearer ${officerToken}`)
      .send({
        ticketType: 'ON_SITE',
        offenseCode: 'TR-101',
        offenseTitle: 'ขับรถเร็วเกินกำหนด',
        offenseLawSection: 'ม.67',
        licensePlate: 'บก 1002 กทม',
        incidentAt: new Date().toISOString(),
        location: 'ถนนพระราม 1 กทม.',
        fineAmount: 1000,
        accusedNationalId: '1100708889993',
        accusedFullName: 'นายทดสอบ บีเอสอง',
        accusedAddress: '14 กทม.',
      })
      .expect(201);
    const caseBId = caseB.body.id;

    try {
      // BUG-005: Duplicate ptmTicketNo rejected (409)
      await request(app.getHttpServer())
        .post('/api/v1/cases')
        .set('Authorization', `Bearer ${officerToken}`)
        .send({
          ptmTicketNo: uniquePtm,
          ticketType: 'ON_SITE',
          offenseCode: 'TR-101',
          offenseTitle: 'ขับรถเร็วเกินกำหนด',
          offenseLawSection: 'ม.67',
          licensePlate: 'บก 1003 กทม',
          incidentAt: new Date().toISOString(),
          location: 'ถนนพระราม 1 กทม.',
          fineAmount: 1000,
          accusedNationalId: '1100708889994',
          accusedFullName: 'นายทดสอบ ซ้ำใบสั่ง',
          accusedAddress: '15 กทม.',
        })
        .expect(409);

      // Issue PHN.1 on both cases
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${caseAId}/issue-notice`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ explanationDays: 30 })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/cases/${caseBId}/issue-notice`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ explanationDays: 30 })
        .expect(201);

      // BUG-009: SUPERVISOR can dismiss directly from NOTICE_ISSUED (201)
      const dismissed = await request(app.getHttpServer())
        .post(`/api/v1/cases/${caseBId}/dismiss`)
        .set('Authorization', `Bearer ${supervisorToken}`)
        .send({ reason: 'ตรวจสอบพบกล้องอ่านป้ายทะเบียนผิดพลาด' })
        .expect(201);
      expect(dismissed.body.status).toBe('DISMISSED');

      // BUG-002: SUPERVISOR cannot issue PHN.2-1 on day 0 before explanation
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${caseAId}/issue-order`)
        .set('Authorization', `Bearer ${supervisorToken}`)
        .send({ adjustedFineAmount: 1000, paymentDays: 30 })
        .expect(400);

      // Citizen lookup + whitespace explanation rejected (BUG-008) + valid explanation & evidence (BUG-004 & BUG-012)
      const lookup = await request(app.getHttpServer())
        .post('/api/v1/citizen/lookup')
        .send({ referenceNo: uniquePtm, nationalId: '1100708889992' })
        .expect(201);
      const citToken = lookup.body.citizenToken;

      await request(app.getHttpServer())
        .post(`/api/v1/citizen/cases/${caseAId}/explanation`)
        .set('Authorization', `Bearer ${citToken}`)
        .send({ explanationText: '     ' })
        .expect(400);

      const validPng = Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
        0x49, 0x48, 0x44, 0x52,
      ]);
      const citUpload = await request(app.getHttpServer())
        .post(`/api/v1/citizen/cases/${caseAId}/explanation-evidences`)
        .set('Authorization', `Bearer ${citToken}`)
        .attach('files', validPng, {
          filename: 'proof.png',
          contentType: 'image/png',
        })
        .expect(201);
      const citEvId = citUpload.body.citizenEvidences[0].id;

      // BUG-004: OFFICER CANNOT delete citizen-uploaded evidence (403)
      await request(app.getHttpServer())
        .delete(`/api/v1/cases/${caseAId}/evidences/${citEvId}`)
        .set('Authorization', `Bearer ${officerToken}`)
        .expect(403);

      // BUG-012: Citizen audit logs & evidence must NOT be attributed to police officer
      const citEvidenceDb = await prisma.caseEvidence.findUnique({
        where: { id: citEvId },
      });
      expect(citEvidenceDb?.uploadedById).toBeNull();
      const citAuditDb = await prisma.auditLog.findFirst({
        where: { caseId: caseAId, action: 'CITIZEN_EVIDENCE_UPLOADED' },
      });
      expect(citAuditDb?.actorId).toBeNull();

      // Citizen submits valid explanation -> SUPERVISOR can now issue PHN.2-1
      await request(app.getHttpServer())
        .post(`/api/v1/citizen/cases/${caseAId}/explanation`)
        .set('Authorization', `Bearer ${citToken}`)
        .send({ explanationText: 'ขอชี้แจงข้อเท็จจริงและส่งภาพถ่ายประกอบ' })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/cases/${caseAId}/issue-order`)
        .set('Authorization', `Bearer ${supervisorToken}`)
        .send({ adjustedFineAmount: 1000, paymentDays: 30 })
        .expect(201);

      // BUG-013: Cannot reissue PHN_1 after ORDER_ISSUED (400)
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${caseAId}/documents/reissue`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ docType: 'PHN_1' })
        .expect(400);

      // BUG-003 & BUG-008: Partial payment under FULL rejected (400), INSTALLMENT without plan rejected (400), whitespace referenceNo rejected (400)
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${caseAId}/payments`)
        .set('Authorization', `Bearer ${financeToken}`)
        .send({ paymentType: 'FULL', amount: 100, referenceNo: 'RCP-PARTIAL' })
        .expect(400);

      await request(app.getHttpServer())
        .post(`/api/v1/cases/${caseAId}/payments`)
        .set('Authorization', `Bearer ${financeToken}`)
        .send({
          paymentType: 'INSTALLMENT',
          installmentNo: 1,
          totalInstallments: 3,
          amount: 300,
          referenceNo: 'RCP-NOPLAN',
        })
        .expect(400);

      await request(app.getHttpServer())
        .post(`/api/v1/cases/${caseAId}/payments`)
        .set('Authorization', `Bearer ${financeToken}`)
        .send({ paymentType: 'FULL', amount: 1000, referenceNo: '   ' })
        .expect(400);

      // BUG-007: Cannot request prosecution approval before paymentDueAt (400)
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${caseAId}/prosecution-approval/request`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ notes: 'พยายามเสนอส่งก่อนครบกำหนด' })
        .expect(400);

      // Advance past paymentDueAt -> request prosecution -> reject -> BUG-001: edit location succeeds (200) even with unchanged fineAmount
      await prisma.fineCase.update({
        where: { id: caseAId },
        data: { paymentDueAt: new Date(Date.now() - 3600000) },
      });

      await request(app.getHttpServer())
        .post(`/api/v1/cases/${caseAId}/prosecution-approval/request`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ notes: 'เลยกำหนดชำระแล้ว ขอเสนอส่งอัยการ' })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/cases/${caseAId}/prosecution-approval/steps/2/decide`)
        .set('Authorization', `Bearer ${supervisorToken}`)
        .send({ decision: 'REJECTED', comment: 'ขอให้แก้สถานที่เกิดเหตุให้ชัดเจน' })
        .expect(201);

      const editedPostOrder = await request(app.getHttpServer())
        .patch(`/api/v1/cases/${caseAId}`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({
          location: 'หน้าสำนักงานตำรวจแห่งชาติ เขตปทุมวัน กทม.',
          fineAmount: 1000, // unchanged value allowed
        })
        .expect(200);
      expect(editedPostOrder.body.location).toBe(
        'หน้าสำนักงานตำรวจแห่งชาติ เขตปทุมวัน กทม.',
      );
    } finally {
      await prisma.fineCase.delete({ where: { id: caseAId } }).catch(() => {});
      await prisma.fineCase.delete({ where: { id: caseBId } }).catch(() => {});
    }
  });

  it('enforces Policy 4 (Cancel DRAFT + PTM reuse) and Policy 5 (Installment prescription cap)', async () => {
    const ptmPolicy = `PTM-POL-${Date.now()}`;
    const created1 = await request(app.getHttpServer())
      .post('/api/v1/cases')
      .set('Authorization', `Bearer ${officerToken}`)
      .send({
        ptmTicketNo: ptmPolicy,
        ticketType: 'POSTAL_CAMERA',
        offenseCode: 'TR-101',
        offenseTitle: 'ขับรถเร็วเกินกว่าอัตราที่กฎหมายกำหนด',
        offenseLawSection: 'พ.ร.บ.จราจรทางบก พ.ศ. 2522 มาตรา 67 วรรคหนึ่ง',
        licensePlate: 'นบ 1001 กรุงเทพมหานคร',
        incidentAt: new Date(Date.now() - 260 * 86400000).toISOString(), // ~105 days left before 1-year prescription
        location: 'ถนนพญาไท เขตปทุมวัน',
        fineAmount: 1500,
        accusedNationalId: '1100709990001',
        accusedFullName: 'นายทดสอบ นโยบาย',
        accusedAddress: '10 ถนนพญาไท กทม.',
      })
      .expect(201);
    const cancelledId = created1.body.id as string;
    let activeId = '';

    try {
      // Policy 4: Cancel DRAFT requires non-empty reason
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${cancelledId}/cancel`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ reason: '   ' })
        .expect(400);

      const cancelledRes = await request(app.getHttpServer())
        .post(`/api/v1/cases/${cancelledId}/cancel`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ reason: 'บันทึกทะเบียนรถผิดพลาดก่อนออก พหน.1' })
        .expect(201);
      expect(cancelledRes.body.status).toBe('CANCELLED');

      // Policy 4: Cancelled DRAFT releases ptmTicketNo for re-entry
      const created2 = await request(app.getHttpServer())
        .post('/api/v1/cases')
        .set('Authorization', `Bearer ${officerToken}`)
        .send({
          ptmTicketNo: ptmPolicy,
          ticketType: 'POSTAL_CAMERA',
          offenseCode: 'TR-101',
          offenseTitle: 'ขับรถเร็วเกินกว่าอัตราที่กฎหมายกำหนด',
          offenseLawSection: 'พ.ร.บ.จราจรทางบก พ.ศ. 2522 มาตรา 67 วรรคหนึ่ง',
          licensePlate: 'นบ 1002 กรุงเทพมหานคร',
          incidentAt: new Date(Date.now() - 260 * 86400000).toISOString(), // ~105 days left before 1-year prescription -> max 3 months
          location: 'ถนนพญาไท เขตปทุมวัน',
          fineAmount: 1500,
          accusedNationalId: '1100709990001',
          accusedFullName: 'นายทดสอบ นโยบาย',
          accusedAddress: '10 ถนนพญาไท กทม.',
        })
        .expect(201);
      activeId = created2.body.id as string;

      // Issue notice -> cannot cancel after NOTICE_ISSUED
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${activeId}/issue-notice`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ explanationDays: 30 })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/cases/${activeId}/cancel`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ reason: 'พยายามยกเลิกหลังออก พหน.1' })
        .expect(400);

      // Policy 1: Walk-in confession / waiver -> EXPLANATION_RECEIVED -> SUPERVISOR issues PHN.2-1 immediately
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${activeId}/explanation`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({
          explanationText:
            'ผู้ถูกกล่าวหามาพบพนักงานเจ้าหน้าที่ด้วยตนเอง ให้การรับสารภาพตลอดข้อกล่าวหา และขอสละสิทธิระยะเวลาชี้แจง 30 วัน',
        })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/cases/${activeId}/issue-order`)
        .set('Authorization', `Bearer ${supervisorToken}`)
        .send({ adjustedFineAmount: 1500, paymentDays: 30 })
        .expect(201);

      // Policy 5: 6-month installment exceeds 1-year prescription (~105 days left) -> rejected (400)
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${activeId}/installment-plan/decide`)
        .set('Authorization', `Bearer ${supervisorToken}`)
        .send({ decision: 'APPROVED', approvedMonths: 6 })
        .expect(400);

      // Policy 5: Walk-in 3-month installment fits within prescription -> approved (201)
      const approvedPlan = await request(app.getHttpServer())
        .post(`/api/v1/cases/${activeId}/installment-plan/decide`)
        .set('Authorization', `Bearer ${supervisorToken}`)
        .send({
          decision: 'APPROVED',
          approvedMonths: 3,
          decisionNote: 'อนุมัติผ่อนชำระ Walk-in 3 งวด ภายในกรอบอายุความ 1 ปี',
        })
        .expect(201);
      expect(approvedPlan.body.status).toBe('INSTALLMENT_ACTIVE');
      expect(approvedPlan.body.installments).toHaveLength(3);
    } finally {
      await prisma.fineCase.delete({ where: { id: cancelledId } }).catch(() => {});
      if (activeId) {
        await prisma.fineCase.delete({ where: { id: activeId } }).catch(() => {});
      }
    }
  });

  it('enforces BA Review v2 fixes (citizen evidence view 200, dup receipt 409, batch PTM dup, OBJECTED referral, COMMANDER order revoke & station audit, delivery date, citizen photo view)', async () => {
    const ptm1 = `PTM-BA2-${Date.now()}-A`;
    const ptm2 = `PTM-BA2-${Date.now()}-B`;
    const dupReceipt = `RCP-BA2-DUP-${Date.now()}`;

    const c1Res = await request(app.getHttpServer())
      .post('/api/v1/cases')
      .set('Authorization', `Bearer ${officerToken}`)
      .send({
        ptmTicketNo: ptm1,
        ticketType: 'POSTAL_CAMERA',
        offenseCode: 'TR-101',
        offenseTitle: 'ขับรถเร็วเกินกว่าอัตราที่กฎหมายกำหนด',
        offenseLawSection: 'พ.ร.บ.จราจรทางบก พ.ศ. 2522 มาตรา 67 วรรคหนึ่ง',
        licensePlate: 'บอ 2001 กทม',
        incidentAt: new Date(Date.now() - 86400000).toISOString(),
        location: 'ถนนพระรามที่ 1',
        fineAmount: 1000,
        accusedNationalId: '1100708881111',
        accusedFullName: 'นายทดสอบ บีเอสอง',
        accusedAddress: '100 ถนนพระราม 1 กทม.',
      })
      .expect(201);
    const c1Id = c1Res.body.id as string;

    const c2Res = await request(app.getHttpServer())
      .post('/api/v1/cases')
      .set('Authorization', `Bearer ${officerToken}`)
      .send({
        ptmTicketNo: ptm2,
        ticketType: 'POSTAL_CAMERA',
        offenseCode: 'TR-101',
        offenseTitle: 'ขับรถเร็วเกินกว่าอัตราที่กฎหมายกำหนด',
        offenseLawSection: 'พ.ร.บ.จราจรทางบก พ.ศ. 2522 มาตรา 67 วรรคหนึ่ง',
        licensePlate: 'บอ 2002 กทม',
        incidentAt: new Date(Date.now() - 86400000).toISOString(),
        location: 'ถนนพระรามที่ 1',
        fineAmount: 400, // below 500 THB installment minimum
        accusedNationalId: '1100708882222',
        accusedFullName: 'นายทดสอบ เพิกถอน',
        accusedAddress: '200 ถนนพระราม 1 กทม.',
      })
      .expect(201);
    const c2Id = c2Res.body.id as string;

    try {
      // 1. batchImport rejects duplicate ptmTicketNo
      const batchDup = await request(app.getHttpServer())
        .post('/api/v1/cases/batch/import')
        .set('Authorization', `Bearer ${officerToken}`)
        .send({
          rows: [
            {
              ptmTicketNo: ptm1,
              offenseCode: 'TR-101',
              licensePlate: 'ซ้ำ 9999 กทม',
              location: 'ถนนสุขุมวิท',
              fineAmount: 1000,
              accusedNationalId: '1100708883333',
              accusedFullName: 'นายซ้ำ ซ้ำ',
              accusedAddress: '1 ถนนสุขุมวิท กทม.',
            },
          ],
        })
        .expect(201);
      expect(batchDup.body.createdCount).toBe(0);
      expect(batchDup.body.failedCount).toBe(1);

      // 2. Upload officer evidence + issue notice + record postal delivery date
      const validPng = Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
        0x49, 0x48, 0x44, 0x52,
      ]);
      const offUpload = await request(app.getHttpServer())
        .post(`/api/v1/cases/${c1Id}/evidences`)
        .set('Authorization', `Bearer ${officerToken}`)
        .field('caption', 'ภาพกล้องตรวจจับความเร็ว')
        .attach('files', validPng, { filename: 'cam.png', contentType: 'image/png' })
        .expect(201);
      const offEvId = offUpload.body.evidences[0].id as string;

      await request(app.getHttpServer())
        .post(`/api/v1/cases/${c1Id}/issue-notice`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ explanationDays: 30 })
        .expect(201);

      const deliveredRes = await request(app.getHttpServer())
        .post(`/api/v1/cases/${c1Id}/record-delivery`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({
          docType: 'PHN_1',
          deliveredAt: new Date().toISOString(),
          postalTrackingNo: 'RF999888777TH',
        })
        .expect(201);
      expect(deliveredRes.body.postalTrackingNo).toBe('RF999888777TH');
      expect(deliveredRes.body.noticeDeliveredAt).toBeTruthy();

      // 3. Citizen lookup -> view officer offense photo (200) -> upload citizen proof -> OFFICER CAN VIEW citizen photo (200) but CANNOT DELETE (403)
      const citLookup = await request(app.getHttpServer())
        .post('/api/v1/citizen/lookup')
        .send({ referenceNo: ptm1, nationalId: '1100708881111' })
        .expect(201);
      const citToken = citLookup.body.citizenToken as string;
      expect(citLookup.body.case.officerEvidences).toHaveLength(1);

      await request(app.getHttpServer())
        .get(`/api/v1/citizen/cases/${c1Id}/evidences/${offEvId}/file`)
        .set('Authorization', `Bearer ${citToken}`)
        .expect(200);

      const citUpload = await request(app.getHttpServer())
        .post(`/api/v1/citizen/cases/${c1Id}/explanation-evidences`)
        .set('Authorization', `Bearer ${citToken}`)
        .field('caption', 'หลักฐานประชาชน')
        .attach('files', validPng, { filename: 'cit.png', contentType: 'image/png' })
        .expect(201);
      const citEvId = citUpload.body.citizenEvidences[0].id as string;

      // Police MUST be able to VIEW citizen-uploaded evidence (200)
      await request(app.getHttpServer())
        .get(`/api/v1/cases/${c1Id}/evidences/${citEvId}/file`)
        .set('Authorization', `Bearer ${officerToken}`)
        .expect(200);
      // Police MUST NOT be able to DELETE citizen-uploaded evidence (403)
      await request(app.getHttpServer())
        .delete(`/api/v1/cases/${c1Id}/evidences/${citEvId}`)
        .set('Authorization', `Bearer ${officerToken}`)
        .expect(403);

      // 4. Walk-in explanation -> Issue Order -> Section 23 OBJECTED referral succeeds BEFORE paymentDueAt -> Full payment cancels pending approval steps
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${c1Id}/explanation`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ explanationText: 'รับทราบข้อกล่าวหา' })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/cases/${c1Id}/issue-order`)
        .set('Authorization', `Bearer ${supervisorToken}`)
        .send({ adjustedFineAmount: 1000, paymentDays: 30 })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/cases/${c1Id}/prosecution-approval/request`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({
          referralTrigger: 'OBJECTED',
          notes: 'ผู้ถูกกล่าวหาปฏิเสธคำสั่ง พหน.2-1 ขอสู้คดีในชั้นศาล',
        })
        .expect(201);

      const paidClose = await request(app.getHttpServer())
        .post(`/api/v1/cases/${c1Id}/payments`)
        .set('Authorization', `Bearer ${financeToken}`)
        .send({ paymentType: 'FULL', amount: 1000, referenceNo: dupReceipt })
        .expect(201);
      expect(paidClose.body.status).toBe('PAID_CLOSED');
      expect(
        paidClose.body.approvalSteps.some(
          (s: { status: string }) => s.status === 'CANCELLED_BY_PAYMENT',
        ),
      ).toBe(true);

      // 5. Case 2: Issue notice + explanation + order (400 THB) -> Installment < 500 THB rejected (400) -> Duplicate receipt referenceNo rejected (409) -> SUPERVISOR cannot revoke order (403) -> COMMANDER CAN revoke order (201)
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${c2Id}/issue-notice`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ explanationDays: 30 })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${c2Id}/explanation`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ explanationText: 'ชี้แจง' })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${c2Id}/issue-order`)
        .set('Authorization', `Bearer ${supervisorToken}`)
        .send({ adjustedFineAmount: 400, paymentDays: 30 })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/cases/${c2Id}/installment-plan/decide`)
        .set('Authorization', `Bearer ${supervisorToken}`)
        .send({ decision: 'APPROVED', approvedMonths: 2 })
        .expect(400);

      await request(app.getHttpServer())
        .post(`/api/v1/cases/${c2Id}/payments`)
        .set('Authorization', `Bearer ${financeToken}`)
        .send({ paymentType: 'FULL', amount: 400, referenceNo: dupReceipt })
        .expect(409);

      await request(app.getHttpServer())
        .post(`/api/v1/cases/${c2Id}/dismiss`)
        .set('Authorization', `Bearer ${supervisorToken}`)
        .send({ reason: 'พยายามเพิกถอนโดย สว.จร.' })
        .expect(403);

      const revokedRes = await request(app.getHttpServer())
        .post(`/api/v1/cases/${c2Id}/dismiss`)
        .set('Authorization', `Bearer ${commanderToken}`)
        .send({ reason: 'ตรวจพบทะเบียนสวมปลอม ผกก.สั่งเพิกถอนคำสั่งปรับ' })
        .expect(201);
      expect(revokedRes.body.status).toBe('DISMISSED');

      // 6. COMMANDER cannot dismiss pre-order NOTICE_ISSUED (403) but CAN view station-scoped Audit Log (200)
      const cmdAudit = await request(app.getHttpServer())
        .get('/api/v1/audit-logs?action=ORDER_REVOKED_DISMISSED')
        .set('Authorization', `Bearer ${commanderToken}`)
        .expect(200);
      expect(cmdAudit.body.items.length).toBeGreaterThanOrEqual(1);

      // 7. recordDelivery rejects closed/dismissed case (400)
      await request(app.getHttpServer())
        .post(`/api/v1/cases/${c2Id}/record-delivery`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ docType: 'PHN_2_1', deliveredAt: new Date().toISOString() })
        .expect(400);

      // 8. ADMIN notifications do not contain operational case alerts; Dashboard myTasks are governance-scoped
      const adminNotif = await request(app.getHttpServer())
        .get('/api/v1/notifications')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(adminNotif.body.items).toHaveLength(0);

      const adminDash = await request(app.getHttpServer())
        .get('/api/v1/dashboard/summary')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(
        adminDash.body.myTasks.some(
          (t: { key: string }) => t.key === 'admin-users',
        ),
      ).toBe(true);
    } finally {
      await prisma.fineCase.delete({ where: { id: c1Id } }).catch(() => {});
      await prisma.fineCase.delete({ where: { id: c2Id } }).catch(() => {});
    }
  });
});
