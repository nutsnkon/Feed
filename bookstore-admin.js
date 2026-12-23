(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const bucket = "kf-bookstore-private-pdfs";
  const fields = "id,title,description,price_satang,pdf_path,updated_at";
  const table = "kf_bookstore_books";
  const baht = new Intl.NumberFormat("th-TH", {style:"currency",currency:"THB"});
  const notice = (message, error = false) => {
    $("status").textContent = message;
    $("status").classList.toggle("error", error);
  };
  if (!window.supabase || !window.CFG?.url || !window.CFG?.key) {
    notice("ยังไม่พบการตั้งค่า Supabase สำหรับหน้านี้", true);
    return;
  }
  const db = window.supabase.createClient(window.CFG.url, window.CFG.key, {
    auth: { storageKey: "kf-bookstore-admin-session", detectSessionInUrl: false }
  });
  let selected = null;
  let busy = false;
  let ready = false;
  let listRevision = 0;

  function priceToSatang(text) {
    const match = /^(\d{1,6})(?:\.(\d{1,2}))?$/.exec(text.trim());
    if (!match) throw new Error("กรอกราคา 0 ถึง 999999.99 โดยมีทศนิยมได้ไม่เกิน 2 ตำแหน่ง");
    return Number(match[1]) * 100 + Number((match[2] || "").padEnd(2,"0"));
  }
  async function checkPdf(file) {
    if (!file || !/\.pdf$/i.test(file.name) || file.size < 5 || file.size > 10485760) {
      throw new Error("เลือกไฟล์ PDF ขนาดไม่เกิน 10 MiB");
    }
    const magic = new TextDecoder().decode(await file.slice(0,5).arrayBuffer());
    if (magic !== "%PDF-") throw new Error("ไฟล์ที่เลือกไม่ใช่ PDF");
  }
  function setBusy(value) {
    busy = value;
    for (const control of document.querySelectorAll("button, input, textarea"))
      control.disabled = value;
  }
  function resetEditor() {
    selected = null;
    $("book-form").reset();
    $("editor-title").textContent = "เพิ่มหนังสือ";
    $("pdf").required = true;
    $("pdf-help").textContent = "รับเฉพาะ PDF ไม่เกิน 10 MiB";
    $("cancel").hidden = true;
  }
  function edit(row) {
    if (busy || !ready) return;
    selected = row;
    $("editor-title").textContent = "แก้ไขหนังสือ";
    $("title").value = row.title;
    $("description").value = row.description;
    $("price").value = (row.price_satang/100).toFixed(2);
    $("pdf").value = "";
    $("pdf").required = false;
    $("pdf-help").textContent = "เว้นไว้เพื่อเก็บไฟล์เดิม หรือเลือก PDF ใหม่ไม่เกิน 10 MiB";
    $("cancel").hidden = false;
    $("title").focus();
  }
  async function loadBooks() {
    const current = ++listRevision;
    $("list-status").textContent = "กำลังโหลด…";
    try {
      const {data,error} = await db.from(table).select(fields).order("created_at",{ascending:false}).limit(100);
      if (current !== listRevision || !ready) return;
      if (error) throw error;
      $("books").replaceChildren();
      for (const row of data) {
        const li = document.createElement("li");
        li.className = "row";
        const group = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = row.title;
        const price = document.createElement("div");
        price.textContent = row.price_satang === 0 ? "ฟรี" : baht.format(row.price_satang/100);
        group.append(title,price);
        const button = document.createElement("button");
        button.type = "button";
        button.className = "secondary";
        button.textContent = "แก้ไข";
        button.setAttribute("aria-label", "แก้ไข " + row.title);
        button.addEventListener("click", () => edit(row));
        li.append(group,button);
        $("books").append(li);
      }
      $("list-status").textContent = data.length ? "รายการล่าสุด " + data.length + " เล่ม" : "ยังไม่มีหนังสือ";
    } catch {
      if (current === listRevision) $("list-status").textContent = "โหลดรายการไม่สำเร็จ กรุณาลองใหม่";
    }
  }
  async function openFor(session) {
    ready = false;
    ++listRevision;
    $("admin").hidden = true;
    $("login-panel").hidden = Boolean(session);
    $("logout").hidden = !session;
    $("books").replaceChildren();
    resetEditor();
    if (!session) {
      notice("เข้าสู่ระบบด้วยบัญชีที่ได้รับสิทธิ์แอดมิน");
      return;
    }
    notice("กำลังตรวจสิทธิ์…");
    const {data,error} = await db.rpc("kf_is_bookstore_admin");
    if (error) {
      notice("ตรวจสิทธิ์ไม่ได้ กรุณาตรวจการเชื่อมต่อและการตั้งค่าฐานข้อมูล", true);
      return;
    }
    if (data !== true) {
      notice("บัญชีนี้ไม่มีสิทธิ์จัดการร้านหนังสือ", true);
      return;
    }
    ready = true;
    $("admin").hidden = false;
    notice("เข้าสู่ระบบแอดมินแล้ว");
    await loadBooks();
  }
  $("login").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const {data,error} = await db.auth.signInWithPassword({
        email:$("email").value.trim(), password:$("password").value
      });
      if (error || !data?.session) throw new Error();
      await openFor(data.session);
    } catch {
      notice("เข้าสู่ระบบไม่สำเร็จ กรุณาตรวจอีเมล รหัสผ่าน หรือการเชื่อมต่อ", true);
    } finally {
      $("password").value = "";
      setBusy(false);
    }
  });
  $("logout").addEventListener("click", async () => {
    if (busy) return;
    setBusy(true);
    try {
      const {error} = await db.auth.signOut({scope:"local"});
      if (error) throw error;
      await openFor(null);
    } catch { notice("ออกจากระบบไม่สำเร็จ กรุณาลองใหม่",true); }
    finally { setBusy(false); }
  });
  $("refresh").addEventListener("click", () => { if (ready && !busy) loadBooks(); });
  $("cancel").addEventListener("click", () => { if (!busy) resetEditor(); });
  $("book-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    const previous = selected;
    try {
      const title = $("title").value.trim();
      if (!title || title.length > 150) throw new Error("กรอกชื่อหนังสือไม่เกิน 150 ตัวอักษร");
      const description = $("description").value.trim();
      if (description.length > 2000) throw new Error("คำอธิบายต้องไม่เกิน 2,000 ตัวอักษร");
      const price_satang = priceToSatang($("price").value);
      const file = $("pdf").files[0];
      const id = previous?.id || crypto.randomUUID();
      let pdf_path = previous?.pdf_path;
      if (file || !previous) {
        await checkPdf(file);
        pdf_path = id + "/" + crypto.randomUUID() + ".pdf";
        notice("กำลังอัปโหลด PDF…");
        const {error} = await db.storage.from(bucket).upload(pdf_path,file,{
          contentType:"application/pdf",upsert:false
        });
        if (error) throw new Error("อัปโหลด PDF ไม่สำเร็จ กรุณาตรวจสิทธิ์และการเชื่อมต่อ");
      }
      const data = {title,description,price_satang,pdf_path};
      notice("กำลังบันทึกหนังสือ…");
      const query = previous
        ? db.from(table).update(data).eq("id",id).eq("updated_at",previous.updated_at)
        : db.from(table).insert({id,...data});
      const result = await query.select("id").maybeSingle();
      if (result.error) throw new Error("บันทึกไม่ได้ กรุณาโหลดรายการใหม่เพื่อตรวจผลก่อนลองซ้ำ");
      if (!result.data) throw new Error("บันทึกไม่ได้ รายการอาจถูกแก้ไขแล้ว กรุณาโหลดรายการใหม่");
      resetEditor();
      await loadBooks();
      notice(previous ? "บันทึกการแก้ไขแล้ว" : "เพิ่มหนังสือและเก็บ PDF แบบส่วนตัวแล้ว");
    } catch (error) {
      notice(error instanceof Error ? error.message : "บันทึกไม่สำเร็จ", true);
    } finally { setBusy(false); }
  });
  db.auth.getSession().then(async ({data,error}) => {
    if (error) throw error;
    await openFor(data?.session || null);
  }).catch(() => {
    $("login-panel").hidden = false;
    notice("ตรวจสถานะการเข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่", true);
  });
})();
