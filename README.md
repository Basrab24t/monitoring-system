# نظام متابعة الموازنة (11 قسماً) — حزمة كاملة v2

## محتويات الحزمة
- `index.html` — واجهة الدخول، الشريط العلوي مع الساعة 24 ساعة، ملخص الموازنة، لوحة إنشاء الحسابات، جدول الأقسام الـ 11، جدول المستخدمين، وسجل التدقيق.
- `css/styles.css` — التنسيقات الكاملة للواجهة.
- `js/supabase-config.js` — إعدادات الربط مع `https://zljtzutlrnkshtymmzhd.supabase.co`.
- `js/app.js` — منطق المصادقة، فحص `allowed_depts`، تصدير CSV، إدارة الحسابات، وسجل التدقيق.
- `supabase/functions/admin-create-user/index.ts` — دالة إنشاء الحسابات (تُدار عبر Supabase Edge Functions).
- `supabase/migrations/001_schema_rls.sql` — مرجع الجداول وتفعيل RLS.
