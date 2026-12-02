# التطوير والتحقق من الإصدارات

## البدء

```sh
git clone --branch feature/group-trips-sqlite https://github.com/abud3d/hail.git
cd hail
git status --short
```

ابدأ بفرع عمل من آخر مصدر نشط. للتثبيت من نسخة محددة استخدم الوسم بدل فرع العمل. لا ترفع مجلد المستودع إلى Apache مباشرة. حزمة `install` مخصصة لمجلد موقع جديد، وحزمة `update` لموقع مُركّب. انظر [دليل التثبيت](install.md).

## تشغيل اختبار محلي

تحتاج PHP 8.3 وإضافة `pdo_sqlite` وإصدار Node حديثًا. الاختبار التالي يكتب داخل قاعدة تجريبية.

```sh
state_dir=$(mktemp -d)
chmod 700 "$state_dir"
HAIL_STATE_DIR="$state_dir" PHP_CLI_SERVER_WORKERS=6 php -S 127.0.0.1:8080 -t preview server/router.php
```

في طرفية أخرى:

```sh
node server/tests/smoke.mjs http://127.0.0.1:8080/
```

اختبار الإدارة ضمن نفس الملف عند ضبط `HAIL_TEST_ADMIN_PASSWORD` للاختبار، وتفعيل التجزئة المطابقة في الخادم التجريبي كما في [دليل الإدارة](admin.md). افحص JavaScript وPHP والحزم قبل الإصدار:

```sh
find preview server/tests -type f \( -name '*.js' -o -name '*.mjs' \) -exec node --check {} \;
find server preview deploy/apache -name '*.php' -exec php -l {} \;
git diff --check
out=$(mktemp -d)
python3 deploy/package.py install "$out/install.zip"
python3 deploy/package.py update "$out/update.zip"
unzip -t "$out/install.zip"
unzip -t "$out/update.zip"
```

## فحص تغييرات الخريطة والنشر

1. اختبر على عرض جوال وكمبيوتر. افتح حائل، غيّر المنطقة وارجع، واختبر البحث والتصنيفات والسجل والمفضلة و«الأماكن القريبة». استخدم KML مرخّصًا محليًا لاختبار استيراد مضمون، وافحص المصدر الحي منفصلًا.
2. اختبر تسجيل الإدارة وإنشاء تعليق أو اقتراح وقبوله. تحقق من عدم وجود البريد في مخرجات `contributions` أو `review`. اختبر الرحلة والمنظم والمشارك بعد تعديل PHP أو الجداول.
3. اختبر النسخة المستخرجة من ZIP على Apache وPHP-FPM. تحقق من تحميل ملفات الواجهة بالإصدارات الصحيحة، وأن `/_hail_private/trips.sql` ومنطقة الحالة ترجعان 403 أو 404. صلاحيات الملفات 644، ومجلد الحالة خاص بحساب PHP.
4. اختبر تنبيه التحديث باستجابة `release.json` أعلى من رقم الصفحة، ثم تحقق من بقاء المنطقة ومسار الصفحة والسجل المحلي بعد إعادة التحميل. لا يشغّل هذا الفحص إشعار دفع خارجيًا.
5. سجّل رقم الوسم، والتزام فرع الحزمة، وما اختُبر محليًا أو على الاستضافة. تحقّق من أن رابط ZIP يطابق الأرشيف المختبَر. عند وقوع 403 افحص جذر النطاق والصلاحيات. عند 405 من رابط الإدارة افحص ملف الدخول ومسار PHP الفعلي وذاكرة OPcache، من دون افتراض خدمة PHP-FPM من اسمها وحده.

## إعدادات التشغيل العامة

- طرق القراءة عبر `api.php` تشمل `community` و`contributions` و`review` و`stream`. الكتابة تشمل `review` و`proposal` و`metrics` وإجراءات الرحلة. راجع فروع `server/api.php` عند تغيير عقد API.
- تحديثات الإدارة POST محمية ببيانات الدخول ورمز CSRF. `HAIL_ADMIN_HASH` أو `admin.hash` في دليل الحالة يفعّل الدخول. تبقى تجزئة كلمة المرور وإعدادات Live خارج Git.
- في تثبيت Apache الافتراضي، يحتفظ `_hail_private/state/` بالقاعدة. الحزمة تحفظ إعدادات `.htaccess` وملف API العام في التحديثات القائمة. للحصول على بيانات متسقة أثناء استخدام WAL خذ لقطة SQLite عبر `.backup` أو أداة الاستضافة.
- معاينة GitHub Pages التاريخية موجودة في فرعها الخاص. البيئة الثابتة لا تشغّل PHP أو SQLite والبث.
