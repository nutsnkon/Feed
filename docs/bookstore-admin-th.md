# หน้าแอดมิน KhaoFeed Books

หน้า bookstore-admin.html ใช้บัญชี Supabase เดิม แต่ต้องได้รับสิทธิ์แอดมินเฉพาะร้านก่อน เพิ่มหนังสือ ตั้งราคา (0 บาทได้) แก้ราคา/ชื่อ/คำอธิบาย และอัปโหลด PDF ไม่เกิน 10 MiB ได้จากมือถือหรือคอมพิวเตอร์

## เปิดใช้บนฐานทดสอบก่อน
1. ใช้โปรเจกต์ Supabase ทดสอบที่ยืนยันชื่อแล้ว อย่าใช้ฐานลูกค้าจริงในรอบทดสอบ สำรองข้อมูลก่อนนำ migration ไปใช้ในระบบจริง
2. รันไฟล์ supabase/migrations/20261217011500_kf_bookstore_admin.sql หนึ่งครั้งใน SQL Editor ของโปรเจกต์นั้น สคริปต์สร้างตารางและ bucket ใหม่ ใช้ชื่อเฉพาะ ไม่แก้ตารางข่าวหรือบัญชีเดิม
3. ใน Authentication → Users คัดลอก User UID ของบัญชีคุณเองที่ต้องใช้จัดการร้าน ให้สิทธิ์ด้วย SQL ต่อไปนี้โดยแทนข้อความตัวอย่างด้วย UID จริง อย่าเผยแพร่ UID หรือคีย์ลับใน GitHub
   ~~~sql
   insert into public.kf_bookstore_admins (user_id)
   values ('REPLACE_WITH_ADMIN_AUTH_USER_UUID'::uuid)
   on conflict do nothing;
   ~~~
4. ให้ config.js ของสภาพแวดล้อมทดสอบชี้ไปยัง URL และ publishable/anon key ของโปรเจกต์ทดสอบเท่านั้น ไม่ใส่ service_role หรือ secret key ในเว็บ
5. เปิดหน้า bookstore-admin.html บน HTTPS หรือ localhost จากนั้นเข้าสู่ระบบ ทดสอบเพิ่ม PDF ตัวอย่าง 1 เล่ม ราคา 129.50 บาท แก้เป็น 0 บาท แล้วโหลดรายการใหม่เพื่อดูราคาที่บันทึก
6. ใช้บัญชีทั่วไปและผู้ที่ยังไม่เข้าสู่ระบบตรวจว่าทั้งตารางและไฟล์ PDF ถูกปฏิเสธ ตรวจว่า bucket ยังเป็น Private และไฟล์ไม่เปิดผ่านลิงก์สาธารณะ

ไฟล์ใหม่ใช้ชื่อสุ่มและไม่เขียนทับไฟล์เดิม ถ้าเปลี่ยนไฟล์หรือบันทึกรายการไม่สำเร็จ ไฟล์ที่ยังไม่ถูกอ้างอิงอาจยังอยู่ใน bucket ไม่ควรลบจนกว่าจะตรวจว่าไม่มีรายการที่ใช้ไฟล์นั้น

ยังไม่เปิดขายจริง: รูปสินค้าและราคาหน้าร้านเดิมยังไม่ดึงจากคลังนี้ ยังไม่มีการตรวจสลิปหรือส่ง PDF ให้ผู้ซื้อ และไม่มีการเปลี่ยน QR หรือขั้นตอนชำระเงินเดิม

อ้างอิง: [Supabase Storage access control](https://supabase.com/docs/guides/storage/security/access-control) และ [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
