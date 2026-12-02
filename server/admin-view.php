<?php
declare(strict_types=1);

function e(mixed $value): string {
    return htmlspecialchars((string)$value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}
function when(int $timestamp): string {
    return (new DateTimeImmutable('@'.$timestamp))->setTimezone(new DateTimeZone('Asia/Riyadh'))->format('Y-m-d H:i');
}
function statusLabel(string $status): string {
    return ['approved'=>'معتمد','pending'=>'قيد المراجعة','rejected'=>'مرفوض'][$status] ?? $status;
}

$views = [
    'overview'=>['النظرة العامة','حالة المساهمات وإحصاءات اليوم.'],
    'comments'=>['التعليقات','راجع التعليقات واعتمد ما تريد عرضه للزوار.'],
    'catalog'=>['جميع الأماكن','ابحث في كامل دليل الأماكن وفرز النتائج وعدّل معلومات كل موقع.'],
    'places'=>['الأماكن والمقترحات','راجع الأماكن المقترحة وعدّل بيانات الأماكن المنشورة من اللوحة.'],
    'add-place'=>['إضافة مكان','أدخل بيانات المكان وإحداثياته لنشره مباشرة.'],
    'categories'=>['الأقسام','أضف تصنيفات تظهر في الخريطة ودليل الأماكن.'],
    'content'=>['محتوى الموقع','عدّل نصوص الرئيسية والمزيد والهيدر والتذييل.'],
    'stats'=>['الإحصاءات','مشاهدات الصفحات والنقرات بحسب القسم خلال آخر ٣٠ يومًا.'],
];
$view = is_string($_GET['view'] ?? null) && isset($views[$_GET['view']]) ? $_GET['view'] : 'overview';
[$title,$intro] = $views[$view];
$page = max(1,min(100000,(int)($_GET['page'] ?? 1)));
$offset = ($page-1)*30;
$filter = $_GET['status'] ?? '';
$filterLabels = [''=>'الكل','pending'=>'قيد المراجعة','approved'=>'معتمد','rejected'=>'مرفوض'];
if (!is_string($filter) || !isset($filterLabels[$filter])) $filter = '';
$sourcePlaces = $view === 'places' && in_array($filter,['','approved'],true);
$showCatalog = $view === 'catalog' || $sourcePlaces;
$showCatalogData = $showCatalog || $view === 'categories';
if (in_array($view,['overview','comments','places'],true)) {
    $tables = ['comments'=>'place_comments','places'=>'place_proposals'];
    foreach ($tables as $key=>$table) {
        if ($view === 'overview' || $view === $key) {
            $counts[$key] = array_column(query($db,"SELECT status,COUNT(*) total FROM $table GROUP BY status")->fetchAll(),'total','status');
        }
    }
    if ($view !== 'overview') {
        $table = $tables[$view];
        $where = $filter === '' ? '' : 'WHERE status=?';
        $rows = query($db,"SELECT * FROM $table $where ORDER BY status='pending' DESC,id DESC LIMIT 30 OFFSET $offset",
            $filter === '' ? [] : [$filter])->fetchAll();
        $total = $filter === '' ? array_sum($counts[$view]) : ($counts[$view][$filter] ?? 0);
    }
}
if (in_array($view,['places','add-place','categories'],true)) {
    $categories = query($db,'SELECT name FROM community_categories ORDER BY name')->fetchAll(PDO::FETCH_COLUMN);
}
if ($view === 'content') {
    $settings = array_column(query($db,"SELECT key,value FROM community_settings WHERE key<>'secret'")->fetchAll(),'value','key');
}
$today = new DateTimeImmutable('today',new DateTimeZone('Asia/Riyadh'));
if ($view === 'overview') {
    $visits = query($db,"SELECT count FROM community_metrics WHERE day=? AND metric='visit'",[$today->format('Y-m-d')])->fetchColumn();
}
if ($view === 'stats') {
    $metrics = query($db,'SELECT metric,SUM(count) total FROM community_metrics WHERE day>=? GROUP BY metric ORDER BY total DESC',
        [$today->modify('-29 days')->format('Y-m-d')])->fetchAll();
    $metricNames=['visit'=>'زيارات الصفحات','home'=>'الرئيسية','atlas'=>'الخريطة','listing'=>'الأماكن','trails'=>'المسارات',
        'place'=>'تفاصيل مكان','saved'=>'المحفوظات','contribute'=>'المساهمات','more'=>'المزيد','category'=>'ضغطات التصنيفات',
        'search'=>'استخدام البحث','directions'=>'الاتجاهات','trip'=>'الرحلات','tourism'=>'الدليل السياحي',
        'updates'=>'الجديد','install'=>'التثبيت','outbound'=>'روابط خارجية'];
    foreach (CATEGORY_METRICS as $key=>$label) $metricNames['category:'.$key] = 'التصنيف · '.$label;
}
?>
<!doctype html>
<html lang="ar" dir="rtl">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title><?=e($title)?> · إدارة دليل السياحة والكشتات</title>
<link rel="stylesheet" href="./admin.css?v=0.3.14">
<?php if ($showCatalogData): ?>
<script defer src="./regions.js?v=0.3.14"></script><script defer src="./data.js"></script><script defer src="./city-data.js?v=0.3.14"></script>
<script defer src="./natural-places.js?v=0.3.14"></script><script defer src="./catalog-data.js?v=0.3.14"></script>
<script defer src="./admin-catalog.js?v=0.3.14"></script>
<?php endif; ?></head>
<body class="admin-page">
<div class="admin-shell">
<aside class="admin-sidebar">
  <a class="admin-brand" href="?action=admin">دليل السياحة والكشتات <small>لوحة الإدارة</small></a>
  <nav aria-label="أقسام الإدارة">
  <?php foreach ($views as $key=>[$label]): ?>
    <a href="<?=e(adminUrl($key))?>"<?= $key === $view ? ' aria-current="page"' : '' ?>><?=e($label)?></a>
  <?php endforeach; ?>
  </nav>
  <a class="admin-public" href="./">عرض الموقع ↗</a>
</aside>
<main class="admin-main">
  <div class="admin-page-head"><div><h1><?=e($title)?></h1><p><?=e($intro)?></p></div>
  <?php if ($showCatalogData): ?><label>منطقة الخريطة<select data-region-picker><option>حائل</option></select></label><?php endif; ?>
  <?php if ($view === 'places'): ?><a class="admin-primary" href="<?=e(adminUrl('add-place'))?>">إضافة مكان</a><?php endif; ?>
  </div>
  <?php if (($_GET['saved'] ?? '') === '1'): ?><p class="admin-notice" role="status">تم حفظ التغييرات.</p><?php endif; ?>
<?php if ($view === 'overview'): ?>
  <div class="admin-kpis">
    <a href="<?=e(adminUrl('comments',['status'=>'pending']))?>"><span>تعليقات للمراجعة</span><strong><?=e($counts['comments']['pending'] ?? 0)?></strong></a>
    <a href="<?=e(adminUrl('places',['status'=>'pending']))?>"><span>أماكن للمراجعة</span><strong><?=e($counts['places']['pending'] ?? 0)?></strong></a>
    <a href="<?=e(adminUrl('places',['status'=>'approved']))?>"><span>أماكن معتمدة من اللوحة</span><strong><?=e($counts['places']['approved'] ?? 0)?></strong></a>
    <a href="<?=e(adminUrl('stats'))?>"><span>مشاهدات اليوم</span><strong><?=e($visits ?: 0)?></strong></a>
  </div>
<?php elseif ($view === 'stats'): ?>
  <section class="admin-card"><h2>تفاصيل الاستخدام</h2><p>المشاهدات قد تتضمن زيارات متكررة من المتصفح نفسه.</p>
  <?php if (!$metrics): ?><p>لا توجد إحصاءات مسجلة بعد.</p><?php else: ?>
  <table><thead><tr><th scope="col">المؤشر</th><th scope="col">الإجمالي</th></tr></thead><tbody>
  <?php foreach ($metrics as $entry): ?>
  <tr><th scope="row"><?=e($metricNames[$entry['metric']] ?? (str_starts_with($entry['metric'],'category:custom:') ? 'التصنيف · '.substr($entry['metric'],16) : $entry['metric']))?></th><td><?=e($entry['total'])?></td></tr>
  <?php endforeach; ?></tbody></table>
  <?php endif; ?></section>
<?php elseif ($view === 'comments' || $view === 'places'): ?>
<nav class="admin-filters" aria-label="تصفية حسب الحالة">
<?php foreach ($filterLabels as $status=>$label): ?>
<a href="<?=e(adminUrl($view,['status'=>$status]))?>"<?= $status === $filter ? ' aria-current="page"' : '' ?>><?=e($label)?></a>
<?php endforeach; ?>
</nav>
<?php if ($view === 'places'): ?><h2>المقترحات والأماكن المضافة من اللوحة</h2><?php endif; ?>
<?php if (!$rows): ?><p class="admin-card"><?= $view === 'places' ? 'لا توجد مقترحات أو أماكن مضافة من اللوحة بهذه الحالة.' : 'لا توجد تعليقات بهذه الحالة.' ?></p><?php endif; ?>
<?php if ($view === 'comments'): ?>
<?php foreach ($rows as $row): ?>
<article class="admin-card">
<strong><?=e($row['place_name'] ?: 'المكان '.$row['place'])?></strong>
<p><?=e($row['comment'])?></p>
<p class="admin-meta">الاسم: <?=e(contributorName($row))?> · <?=e(when((int)$row['created']))?> · <?=e(statusLabel($row['status']))?><?php if ($row['contact_email'] !== ''): ?> · البريد: <bdi><?=e($row['contact_email'])?></bdi><?php endif; ?></p>
<form method="post" class="admin-tools">
<input type="hidden" name="csrf" value="<?=e($csrf)?>"><input type="hidden" name="op" value="comment">
<input type="hidden" name="id" value="<?=e($row['id'])?>">
<button name="status" value="approved">اعتماد</button><button name="status" value="rejected">رفض</button><button name="status" value="pending">إعادة للمراجعة</button>
</form></article>
<?php endforeach; ?>
<?php else: ?>
<?php foreach ($rows as $row): $point=json_decode($row['point'],true,flags:JSON_THROW_ON_ERROR); ?>
<article class="admin-card">
<details><summary><?=e($row['name'])?> · <?=e(statusLabel($row['status']))?></summary>
<p class="admin-meta">الاسم: <?=e(contributorName($row))?> · <?=e(when((int)$row['created']))?> · <?=e(statusLabel($row['status']))?><?php if ($row['contact_email'] !== ''): ?> · البريد: <bdi><?=e($row['contact_email'])?></bdi><?php endif; ?></p>
<form method="post">
<input type="hidden" name="csrf" value="<?=e($csrf)?>"><input type="hidden" name="id" value="<?=e($row['id'])?>">
<label>الاسم<input name="name" required maxlength="80" value="<?=e($row['name'])?>"></label>
<label>المنطقة<select name="region"><?php foreach (MAP_REGIONS as $key=>$label): ?><option value="<?=e($key)?>"<?= $row['region'] === $key ? ' selected' : '' ?>><?=e($label)?></option><?php endforeach; ?></select></label>
<label>القسم<input name="category" list="category-options" maxlength="60" value="<?=e($row['category'])?>"></label>
<label>خط العرض<input name="lat" type="number" min="-90" max="90" step="any" required value="<?=e($point[1])?>"></label>
<label>خط الطول<input name="lon" type="number" min="-180" max="180" step="any" required value="<?=e($point[0])?>"></label>
<label>الوصف<textarea name="note" maxlength="500"><?=e($row['note'])?></textarea></label>
<div class="admin-tools"><button name="status" value="">حفظ التعديل</button>
<button name="status" value="approved">قبول</button><button name="status" value="rejected">رفض أو إلغاء نشر</button>
<input type="hidden" name="op" value="place"></div>
</form></details></article>
<?php endforeach; ?>
<?php endif; ?>
<nav class="admin-tools" aria-label="صفحات النتائج">
<?php if ($page>1): ?><a href="<?=e(adminUrl($view,['status'=>$filter,'page'=>$page-1]))?>">السابق</a><?php endif; ?>
<?php if ($total): ?><span>الصفحة <?=e($page)?> · <?=e($total)?> سجلًا</span><?php endif; ?>
<?php if ($page*30<$total): ?><a href="<?=e(adminUrl($view,['status'=>$filter,'page'=>$page+1]))?>">التالي</a><?php endif; ?>
</nav>
<?php elseif ($view === 'add-place'): ?>
<section class="admin-card">
<form method="post">
<input type="hidden" name="csrf" value="<?=e($csrf)?>"><input type="hidden" name="op" value="place">
<label>الاسم<input name="name" required maxlength="80"></label>
<label>المنطقة<select name="region"><?php foreach (MAP_REGIONS as $key=>$label): ?><option value="<?=e($key)?>"<?= ($_GET['region'] ?? 'hail') === $key ? ' selected' : '' ?>><?=e($label)?></option><?php endforeach; ?></select></label>
<label>القسم<input name="category" list="category-options" maxlength="60"></label>
<label>خط العرض<input name="lat" type="number" min="-90" max="90" step="any" required></label>
<label>خط الطول<input name="lon" type="number" min="-180" max="180" step="any" required></label>
<label>الوصف<textarea name="note" maxlength="500"></textarea></label>
<button>إضافة ونشر</button>
</form>
</section>
<?php elseif ($view === 'categories'): ?>
<section class="admin-card">
<h2>الأقسام الموجودة</h2>
<p id="catalog-status" role="status">يجري تحميل تصنيفات الخريطة…</p>
<ul id="catalog-category-list" class="category-inventory">
  <?php foreach ($categories as $category): ?><li><a href="<?=e(adminUrl('catalog',['category'=>$category]))?>"><?=e($category)?></a></li><?php endforeach; ?>
</ul>
<label>فتح نسخة KML أو JSON محلية<input id="catalog-file" type="file" accept=".kml,.json"></label>
<form method="post" class="admin-tools">
<input type="hidden" name="csrf" value="<?=e($csrf)?>"><input type="hidden" name="op" value="category">
<label>اسم القسم<input name="name" maxlength="60" required></label><button>إضافة قسم</button>
</form></section>
<?php elseif ($view === 'content'): ?>
<section class="admin-card">
<p>اترك الحقل فارغًا للعودة إلى النص الافتراضي.</p>
<form method="post">
<input type="hidden" name="csrf" value="<?=e($csrf)?>"><input type="hidden" name="op" value="content">
<?php foreach (CONTENT_FIELDS as $key=>$label): ?>
<label><?=e($label)?><textarea name="<?=e($key)?>" maxlength="280"><?=e($settings[$key] ?? '')?></textarea></label>
<?php endforeach; ?>
<button>حفظ المحتوى</button>
</form></section>
<?php endif; ?>
<?php if ($showCatalog): ?>
<section class="admin-card" id="admin-catalog"<?= $sourcePlaces ? ' data-source-only="true"' : '' ?>>
  <?php if ($sourcePlaces): ?><h2>أماكن الخريطة الحالية</h2><p>تشمل الأماكن من الكتالوج المدمج والخريطة الأصلية.</p><?php endif; ?>
  <div class="catalog-filters">
    <label>بحث الاسم أو الوصف<input id="catalog-search" type="search" maxlength="190"></label>
    <label>التصنيف<select id="catalog-category"></select></label>
    <label>الفرز<select id="catalog-sort"><option value="name">الاسم تصاعديًا</option><option value="reverse">الاسم تنازليًا</option><option value="category">التصنيف</option></select></label>
    <label>فتح نسخة KML أو JSON محلية<input id="catalog-file" type="file" accept=".kml,.json"></label>
  </div>
  <p id="catalog-status" role="status"></p>
  <p id="catalog-count" aria-live="polite"></p>
  <div class="catalog-table"><table><thead><tr><th scope="col">المكان</th><th scope="col">التصنيفات</th><th scope="col">النوع</th><th scope="col">الإجراء</th></tr></thead><tbody id="catalog-rows"></tbody></table></div>
  <nav class="admin-tools" aria-label="صفحات الأماكن"><button type="button" id="catalog-prev">السابق</button><button type="button" id="catalog-next">التالي</button></nav>
</section>
<?php endif; ?>
<?php if ($view === 'catalog'): ?>
<section class="admin-card" id="catalog-editor" hidden>
  <h2>تعديل بيانات المكان</h2>
  <form method="post">
    <input type="hidden" name="csrf" value="<?=e($csrf)?>"><input type="hidden" name="op" value="catalog-edit">
    <input type="hidden" name="place">
    <label>اسم المكان<input name="name" maxlength="190" required></label>
    <label>التصنيفات، كل تصنيف في سطر<textarea name="categories" maxlength="970"></textarea></label>
    <label>الوصف<textarea name="description" maxlength="2000"></textarea></label>
    <div id="catalog-coordinates" class="catalog-filters">
      <label>خط العرض<input name="lat" type="number" min="-90" max="90" step="any"></label>
      <label>خط الطول<input name="lon" type="number" min="-180" max="180" step="any"></label>
    </div>
    <div class="admin-tools"><button type="submit" class="admin-primary">حفظ التعديل</button><a id="catalog-map-link" target="_blank" rel="noopener">فتح المكان في الموقع</a></div>
  </form>
</section>
<?php endif; ?>
<?php if (in_array($view,['places','add-place'],true)): ?>
<datalist id="category-options"><?php foreach ($categories as $category): ?><option value="<?=e($category)?>"><?php endforeach; ?></datalist>
<?php endif; ?>
</main></div></body></html>
