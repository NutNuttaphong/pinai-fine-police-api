import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { encryptPii, maskNationalId } from '../src/common/utils/pii-crypto.util';

const prisma = new PrismaClient();

async function main() {
  const stationBkk = await prisma.policeStation.upsert({
    where: { code: 'STN-10101' },
    update: {
      address: '266 ถนนพระรามที่ 1 แขวงปทุมวัน เขตปทุมวัน กรุงเทพมหานคร 10330',
      phone: '02-215-2991',
    },
    create: {
      code: 'STN-10101',
      name: 'สน.ปทุมวัน',
      province: 'กรุงเทพมหานคร',
      address: '266 ถนนพระรามที่ 1 แขวงปทุมวัน เขตปทุมวัน กรุงเทพมหานคร 10330',
      phone: '02-215-2991',
    },
  });

  const stationCm = await prisma.policeStation.upsert({
    where: { code: 'STN-50101' },
    update: {
      address: '1 ถนนราชดำเนิน ตำบลศรีภูมิ อำเภอเมืองเชียงใหม่ จังหวัดเชียงใหม่ 50200',
      phone: '053-276-040',
    },
    create: {
      code: 'STN-50101',
      name: 'สภ.เมืองเชียงใหม่',
      province: 'เชียงใหม่',
      address: '1 ถนนราชดำเนิน ตำบลศรีภูมิ อำเภอเมืองเชียงใหม่ จังหวัดเชียงใหม่ 50200',
      phone: '053-276-040',
    },
  });

  const passwordHash = await bcrypt.hash('Police@2569', 10);

  const officer = await prisma.user.upsert({
    where: { officerCode: 'POL-1001' },
    update: {},
    create: {
      officerCode: 'POL-1001',
      passwordHash,
      fullName: 'สมชาย ใจซื่อ',
      rank: 'ร.ต.อ.',
      role: 'OFFICER',
      stationId: stationBkk.id,
    },
  });

  const supervisor = await prisma.user.upsert({
    where: { officerCode: 'POL-2001' },
    update: {},
    create: {
      officerCode: 'POL-2001',
      passwordHash,
      fullName: 'วิชัย พิทักษ์ธรรม',
      rank: 'พ.ต.ท.',
      role: 'SUPERVISOR',
      stationId: stationBkk.id,
    },
  });

  const finance = await prisma.user.upsert({
    where: { officerCode: 'POL-3001' },
    update: {},
    create: {
      officerCode: 'POL-3001',
      passwordHash,
      fullName: 'สุนิสา รัตนากร',
      rank: 'ร.ต.ท.หญิง',
      role: 'FINANCE',
      stationId: stationBkk.id,
    },
  });

  await prisma.user.upsert({
    where: { officerCode: 'POL-4001' },
    update: {},
    create: {
      officerCode: 'POL-4001',
      passwordHash,
      fullName: 'อนุชา เกียรติศักดิ์',
      rank: 'พ.ต.อ.',
      role: 'COMMANDER',
      stationId: stationBkk.id,
    },
  });

  await prisma.user.upsert({
    where: { officerCode: 'ADMIN-0001' },
    update: {},
    create: {
      officerCode: 'ADMIN-0001',
      passwordHash,
      fullName: 'ผู้ดูแลระบบกลาง ศจร.ตร.',
      rank: 'พ.ต.อ.',
      role: 'ADMIN',
      stationId: stationBkk.id,
    },
  });

  await prisma.user.upsert({
    where: { officerCode: 'POL-5001' },
    update: {},
    create: {
      officerCode: 'POL-5001',
      passwordHash,
      fullName: 'กิตติพงษ์ แสงทอง',
      rank: 'ร.ต.อ.',
      role: 'OFFICER',
      stationId: stationCm.id,
    },
  });

  const defaultOffenses = [
    {
      code: 'TR-101',
      title: 'ขับรถเร็วเกินกว่าอัตราที่กฎหมายกำหนด',
      lawSection: 'พ.ร.บ.จราจรทางบก พ.ศ. 2522 มาตรา 67 วรรคหนึ่ง',
      defaultFine: 1000,
    },
    {
      code: 'TR-105',
      title: 'ฝ่าฝืนสัญญาณไฟจราจรสีแดง',
      lawSection: 'พ.ร.บ.จราจรทางบก พ.ศ. 2522 มาตรา 22(2)',
      defaultFine: 2000,
    },
    {
      code: 'TR-204',
      title: 'จอดรถในที่ห้ามจอด (เส้นขาว-แดง)',
      lawSection: 'พ.ร.บ.จราจรทางบก พ.ศ. 2522 มาตรา 57(10)',
      defaultFine: 500,
    },
    {
      code: 'TR-302',
      title: 'ไม่สวมหมวกนิรภัยขณะขับขี่รถจักรยานยนต์',
      lawSection: 'พ.ร.บ.จราจรทางบก พ.ศ. 2522 มาตรา 122 วรรคหนึ่ง',
      defaultFine: 500,
    },
    {
      code: 'TR-401',
      title: 'ไม่แสดงใบอนุญาตขับขี่เมื่อเจ้าพนักงานเรียกตรวจ',
      lawSection: 'พ.ร.บ.รถยนต์ พ.ศ. 2522 มาตรา 42',
      defaultFine: 1000,
    },
  ];

  for (const off of defaultOffenses) {
    await prisma.offenseCatalog.upsert({
      where: { code: off.code },
      update: {},
      create: off,
    });
  }

  const existingCases = await prisma.fineCase.count();
  if (existingCases === 0) {

  const now = new Date();
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86400000);
  const daysFromNow = (d: number) => new Date(now.getTime() + d * 86400000);

  // Case 1: NOTICE_ISSUED (ใกล้ครบกำหนด 30 วัน)
  const c1 = await prisma.fineCase.create({
    data: {
      caseNumber: 'พน.2569/10101-0001',
      ptmTicketNo: 'PTM-6900182441',
      ticketType: 'POSTAL_CAMERA',
      offenseCode: 'TR-101',
      offenseTitle: 'ขับรถเร็วเกินกว่าอัตราที่กฎหมายกำหนด',
      offenseLawSection: 'พ.ร.บ.จราจรทางบก พ.ศ. 2522 มาตรา 67 วรรคหนึ่ง',
      licensePlate: 'กข 4829 กรุงเทพมหานคร',
      vehicleType: 'รถยนต์นั่งส่วนบุคคลไม่เกิน 7 คน',
      incidentAt: daysAgo(28),
      location: 'ถนนพระรามที่ 1 แขวงปทุมวัน เขตปทุมวัน กทม.',
      fineAmount: 1000,
      status: 'NOTICE_ISSUED',
      noticeIssuedAt: daysAgo(26),
      explanationDueAt: daysFromNow(4),
      stationId: stationBkk.id,
      officerId: officer.id,
      accused: {
        create: {
          nationalIdMasked: maskNationalId('1100701234567'),
          nationalIdEncrypted: encryptPii('1100701234567'),
          fullName: 'นายธนากร สุขสวัสดิ์',
          address: '88/12 ถนนพญาไท แขวงถนนพญาไท เขตราชเทวี กรุงเทพมหานคร 10400',
          phone: '081-234-5678',
        },
      },
      documents: {
        create: {
          docType: 'PHN_1',
          docNumber: 'พหน.1-2569-10101-0001',
          version: 1,
          payloadJson: JSON.stringify({
            noticeDate: daysAgo(26).toISOString(),
            dueDate: daysFromNow(4).toISOString(),
            fineAmount: 1000,
          }),
          issuedById: officer.id,
        },
      },
    },
  });

  // Case 2: EXPLANATION_RECEIVED (รอหัวหน้าพิจารณา)
  await prisma.fineCase.create({
    data: {
      caseNumber: 'พน.2569/10101-0002',
      ptmTicketNo: 'PTM-6900182902',
      ticketType: 'ON_SITE',
      offenseCode: 'TR-204',
      offenseTitle: 'จอดรถในที่ห้ามจอด (เส้นขาว-แดง)',
      offenseLawSection: 'พ.ร.บ.จราจรทางบก พ.ศ. 2522 มาตรา 57(10)',
      licensePlate: '3กก 9012 กรุงเทพมหานคร',
      vehicleType: 'รถยนต์นั่งส่วนบุคคลไม่เกิน 7 คน',
      incidentAt: daysAgo(18),
      location: 'หน้าศูนย์การค้า ถนนราชดำริ เขตปทุมวัน กทม.',
      fineAmount: 500,
      status: 'EXPLANATION_RECEIVED',
      noticeIssuedAt: daysAgo(16),
      explanationDueAt: daysFromNow(14),
      explanationText:
        'ผู้ถูกกล่าวหาชี้แจงว่าจอดชั่วคราวเนื่องจากรถเกิดเหตุเครื่องยนต์ขัดข้อง มีภาพถ่ายใบเรียกช่างฉุกเฉินประกอบ',
      explanationAt: daysAgo(5),
      stationId: stationBkk.id,
      officerId: officer.id,
      accused: {
        create: {
          nationalIdMasked: maskNationalId('1101409876543'),
          nationalIdEncrypted: encryptPii('1101409876543'),
          fullName: 'นางสาวณัฐธิดา เจริญผล',
          address: '45 ซอยจุฬาลงกรณ์ 12 แขวงวังใหม่ เขตปทุมวัน กรุงเทพมหานคร 10330',
          phone: '089-876-5432',
        },
      },
      documents: {
        create: {
          docType: 'PHN_1',
          docNumber: 'พหน.1-2569-10101-0002',
          version: 1,
          payloadJson: JSON.stringify({
            noticeDate: daysAgo(16).toISOString(),
            dueDate: daysFromNow(14).toISOString(),
            fineAmount: 500,
          }),
          issuedById: officer.id,
        },
      },
    },
  });

  // Case 3: ORDER_ISSUED (ออก พหน.2-1 แล้ว รอชำระ/เกินกำหนดเตรียมส่งอัยการ)
  await prisma.fineCase.create({
    data: {
      caseNumber: 'พน.2569/10101-0003',
      ptmTicketNo: 'PTM-6900171120',
      ticketType: 'POSTAL_CAMERA',
      offenseCode: 'TR-105',
      offenseTitle: 'ฝ่าฝืนสัญญาณไฟจราจรสีแดง',
      offenseLawSection: 'พ.ร.บ.จราจรทางบก พ.ศ. 2522 มาตรา 22(2)',
      licensePlate: 'ฌร 7721 กรุงเทพมหานคร',
      vehicleType: 'รถกระบะบรรทุกส่วนบุคคล',
      incidentAt: daysAgo(52),
      location: 'แยกปทุมวัน ถนนพญาไท เขตปทุมวัน กทม.',
      fineAmount: 2000,
      status: 'ORDER_ISSUED',
      noticeIssuedAt: daysAgo(50),
      explanationDueAt: daysAgo(20),
      orderIssuedAt: daysAgo(18),
      paymentDueAt: daysAgo(2),
      stationId: stationBkk.id,
      officerId: officer.id,
      accused: {
        create: {
          nationalIdMasked: maskNationalId('3100501122334'),
          nationalIdEncrypted: encryptPii('3100501122334'),
          fullName: 'นายเอกชัย มั่นคง',
          address: '102/5 หมู่ 3 ต.บางแก้ว อ.บางพลี จ.สมุทรปราการ 10540',
          phone: '086-555-1920',
        },
      },
      documents: {
        create: [
          {
            docType: 'PHN_1',
            docNumber: 'พหน.1-2569-10101-0003',
            version: 1,
            payloadJson: JSON.stringify({ fineAmount: 2000 }),
            issuedById: officer.id,
            issuedAt: daysAgo(50),
          },
          {
            docType: 'PHN_2_1',
            docNumber: 'พหน.2-1-2569-10101-0003',
            version: 1,
            payloadJson: JSON.stringify({
              fineAmount: 2000,
              paymentDueAt: daysAgo(2).toISOString(),
            }),
            issuedById: supervisor.id,
            issuedAt: daysAgo(18),
          },
        ],
      },
    },
  });

  // Case 4: PAID_CLOSED
  await prisma.fineCase.create({
    data: {
      caseNumber: 'พน.2569/10101-0004',
      ptmTicketNo: 'PTM-6900168890',
      ticketType: 'ON_SITE',
      offenseCode: 'TR-302',
      offenseTitle: 'ไม่สวมหมวกนิรภัยขณะขับขี่รถจักรยานยนต์',
      offenseLawSection: 'พ.ร.บ.จราจรทางบก พ.ศ. 2522 มาตรา 122 วรรคหนึ่ง',
      licensePlate: '1กฌ 5510 กรุงเทพมหานคร',
      vehicleType: 'รถจักรยานยนต์',
      incidentAt: daysAgo(35),
      location: 'ถนนบรรทัดทอง แขวงรองเมือง เขตปทุมวัน กทม.',
      fineAmount: 500,
      status: 'PAID_CLOSED',
      noticeIssuedAt: daysAgo(35),
      explanationDueAt: daysAgo(5),
      orderIssuedAt: daysAgo(10),
      paymentDueAt: daysFromNow(20),
      stationId: stationBkk.id,
      officerId: officer.id,
      accused: {
        create: {
          nationalIdMasked: maskNationalId('1102003344556'),
          nationalIdEncrypted: encryptPii('1102003344556'),
          fullName: 'นายปิยะพงษ์ รุ่งเรือง',
          address: '19 ซอยรองเมือง 5 แขวงรองเมือง เขตปทุมวัน กทม. 10330',
          phone: '092-345-8899',
        },
      },
      payments: {
        create: {
          paymentType: 'FULL',
          installmentNo: 1,
          totalInstallments: 1,
          amount: 500,
          status: 'PAID',
          referenceNo: 'RCP-2569-10101-0091',
          note: 'ชำระผ่าน PromptPay ณ สถานี',
          recordedById: finance.id,
          paidAt: daysAgo(8),
        },
      },
    },
  });

  // Case 5: DRAFT
  await prisma.fineCase.create({
    data: {
      caseNumber: 'พน.2569/10101-0005',
      ptmTicketNo: 'PTM-6900190112',
      ticketType: 'ON_SITE',
      offenseCode: 'TR-401',
      offenseTitle: 'ไม่แสดงใบอนุญาตขับขี่เมื่อเจ้าพนักงานเรียกตรวจ',
      offenseLawSection: 'พ.ร.บ.รถยนต์ พ.ศ. 2522 มาตรา 42',
      licensePlate: 'ขง 1122 ชลบุรี',
      vehicleType: 'รถยนต์นั่งส่วนบุคคลไม่เกิน 7 คน',
      incidentAt: daysAgo(1),
      location: 'จุดตรวจหน้าสนามศุภชลาศัย ถนนพระรามที่ 1 กทม.',
      fineAmount: 1000,
      status: 'DRAFT',
      stationId: stationBkk.id,
      officerId: officer.id,
      accused: {
        create: {
          nationalIdMasked: maskNationalId('1200105566778'),
          nationalIdEncrypted: encryptPii('1200105566778'),
          fullName: 'นายวรพล กิจเจริญ',
          address: '201/4 ต.แสนสุข อ.เมืองชลบุรี จ.ชลบุรี 20130',
          phone: '084-222-3131',
        },
      },
    },
  });

  // Case 6: REFERRED_PROSECUTOR
  await prisma.fineCase.create({
    data: {
      caseNumber: 'พน.2569/10101-0006',
      ptmTicketNo: 'PTM-6900150021',
      ticketType: 'POSTAL_CAMERA',
      offenseCode: 'TR-105',
      offenseTitle: 'ฝ่าฝืนสัญญาณไฟจราจรสีแดง',
      offenseLawSection: 'พ.ร.บ.จราจรทางบก พ.ศ. 2522 มาตรา 22(2)',
      licensePlate: '7กข 3399 กรุงเทพมหานคร',
      vehicleType: 'รถยนต์นั่งส่วนบุคคลไม่เกิน 7 คน',
      incidentAt: daysAgo(70),
      location: 'แยกราชประสงค์ ถนนเพลินจิต กทม.',
      fineAmount: 2000,
      status: 'REFERRED_PROSECUTOR',
      noticeIssuedAt: daysAgo(68),
      explanationDueAt: daysAgo(38),
      orderIssuedAt: daysAgo(35),
      paymentDueAt: daysAgo(5),
      prosecutorRefNo: 'อส.2569/10101-0014',
      prosecutorNotes: 'ผู้ถูกกล่าวหาไม่ชำระค่าปรับภายใน 30 วันหลังได้รับคำสั่ง พหน.2-1 ส่งสำนวนฟ้องคดีตามมาตรา 23',
      referredAt: daysAgo(2),
      stationId: stationBkk.id,
      officerId: officer.id,
      accused: {
        create: {
          nationalIdMasked: maskNationalId('1100807788990'),
          nationalIdEncrypted: encryptPii('1100807788990'),
          fullName: 'นายชัชวาลย์ พงษ์สุวรรณ',
          address: '55/9 ถนนสุขุมวิท แขวงคลองเตย เขตคลองเตย กทม. 10110',
          phone: '081-999-4433',
        },
      },
    },
  });

  await prisma.auditLog.create({
    data: {
      caseId: c1.id,
      actorId: officer.id,
      action: 'CASE_SEEDED_NOTICE_ISSUED',
      afterJson: JSON.stringify({ status: 'NOTICE_ISSUED' }),
      ipAddress: '127.0.0.1',
    },
  });

    console.log('Seeded Pinai Fine Police stations, users, and 6 sample cases.');
  } else {
    console.log('Seed data already exists, skipping sample cases.');
  }

  // Always run backfill AFTER sample cases exist so single-run fresh DB is 100% populated (BUG-008)
  const existingDocsWithoutCode = await prisma.caseDocument.findMany({
    where: { verificationCode: null },
    orderBy: { issuedAt: 'asc' },
    select: { id: true },
  });
  for (let i = 0; i < existingDocsWithoutCode.length; i++) {
    await prisma.caseDocument.update({
      where: { id: existingDocsWithoutCode[i].id },
      data: {
        verificationCode: `PFP-2569-${String(i + 1).padStart(4, '0')}-SEED`,
      },
    });
  }

  const casesWithoutPrescription = await prisma.fineCase.findMany({
    where: { prescriptionDueAt: null },
    select: { id: true, incidentAt: true },
  });
  for (const c of casesWithoutPrescription) {
    await prisma.fineCase.update({
      where: { id: c.id },
      data: {
        prescriptionDueAt: new Date(c.incidentAt.getTime() + 365 * 86400000),
      },
    });
  }

  const paymentsWithoutReceiptCode = await prisma.paymentRecord.findMany({
    where: { receiptVerificationCode: null },
    orderBy: { paidAt: 'asc' },
    select: { id: true },
  });
  for (let i = 0; i < paymentsWithoutReceiptCode.length; i++) {
    await prisma.paymentRecord.update({
      where: { id: paymentsWithoutReceiptCode[i].id },
      data: {
        receiptVerificationCode: `RCP-2569-${String(i + 1).padStart(4, '0')}-SEED`,
      },
    });
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
