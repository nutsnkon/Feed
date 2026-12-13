# ข่าวฟีด: วิธีขึ้นโฮสต์
1. Supabase: สร้างโปรเจกต์ แล้วรัน `supabase/schema.sql` ใน SQL Editor
2. ใส่ Project URL และ anon/publishable key ใน `config.js`
3. GitHub: สร้าง repo อัปโหลดทุกไฟล์ (รวมโฟลเดอร์ `.github`) แล้วเปิด Settings → Pages → Deploy from a branch → main / root
4. Supabase → Authentication → URL Configuration: ใส่ URL ของ GitHub Pages ใน Site URL และ Redirect URLs
5. ถ้าใช้ Google login: เปิด Providers → Google และใส่ Client ID/Secret จาก Google Cloud
6. GitHub → Settings → Secrets and variables → Actions
   - Secrets: `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` (service_role/secret), `GEMINI_API_KEY` (สร้างที่ aistudio.google.com)
   - Variables: `RSS_FEEDS` = ลิงก์ RSS คั่นด้วยช่องว่าง (เลือกแหล่งที่เงื่อนไขอนุญาตให้นำไปสรุป)
7. แท็บ Actions → fetch-news → Run workflow เพื่อดึงข่าวรอบแรก

ข้อควรรู้: Gemini free tier มีโควตาจำกัด และข้อมูลที่ส่งอาจถูกใช้ปรับปรุงผลิตภัณฑ์ของ Google, อีเมลล็อกอินในตัวของ Supabase ส่งได้จำกัด (เปิดจริงควรตั้ง SMTP เอง),
GitHub อาจรันตามเวลาช้า และปิดตารางเวลาใน repo สาธารณะที่ไม่มีความเคลื่อนไหว 60 วัน
