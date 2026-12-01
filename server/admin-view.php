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

$catalog = publicCommunity($db);
$categories = $catalog['categories'];
$page = max(1,min(100000,(int)($_GET['page'] ?? 1)));
$offset = ($page-1)*30;
$comments = query($db,"SELECT * FROM place_comments ORDER BY status='pending' DESC,id DESC LIMIT 30 OFFSET $offset")->fetchAll();
$proposals = query($db,"SELECT * FROM place_proposals ORDER BY status='pending' DESC,id DESC LIMIT 30 OFFSET $offset")->fetchAll();
$metrics = query($db,'SELECT metric,SUM(count) total FROM community_metrics WHERE day>=? GROUP BY metric ORDER BY total DESC',
    [(new DateTimeImmutable('today',new DateTimeZone('Asia/Riyadh')))->modify('-29 days')->format('Y-m-d')])->fetchAll();
$counts = [];
foreach (['place_comments','place_proposals'] as $table) {
    $counts[$table] = array_column(query($db,"SELECT status,COUNT(*) total FROM $table GROUP BY status")->fetchAll(),'total','status');
}
$metricNames=['visit'=>'زيارات الصفحات','home'=>'الرئيسية','atlas'=>'الخريطة','listing'=>'الأماكن','trails'=>'المسارات',
    'place'=>'تفاصيل مكان','saved'=>'المحفوظات','contribute'=>'المساهمات','more'=>'المزيد','category'=>'ضغطات التصنيفات',
    'search'=>'استخدام البحث','directions'=>'الاتجاهات','trip'=>'الرحلات','tourism'=>'الدليل السياحي',
    'updates'=>'الجديد','install'=>'التثبيت','outbound'=>'روابط خارجية'];
foreach (CATEGORY_METRICS as $key=>$label) $metricNames['category:'.$key] = 'التصنيف · '.$label;
?>
<!doctype html>
<html lang="ar" dir="rtl">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>لوحة إدارة دليل السياحة والكشتات</title>
<link rel="stylesheet" href="./site.css?v=0.3.7"></head>
<body class="admin-page">
<header><div class="wrap top"><strong>لوحة الإدارة</strong><a href="./">الموقع</a></div></header>
<main class="wrap">
<h1>لوحة إدارة دليل السياحة والكشتات</h1>
<nav class="tools" aria-label="أقسام الإدارة"><a href="#stats">الإحصاءات</a><a href="#comments">التعليقات</a><a href="#places">الأماكن</a><a href="#categories">الأقسام</a><a href="#content">محتوى الموقع</a></nav>
<section id="stats" class="updates-card">
<h2>الإحصاءات · آخر ٣٠ يومًا</h2>
<p>تعليقات للمراجعة <?=e($counts['place_comments']['pending'] ?? 0)?> · أماكن للمراجعة <?=e($counts['place_proposals']['pending'] ?? 0)?> · أماكن معتمدة من اللوحة <?=e($counts['place_proposals']['approved'] ?? 0)?></p>
<p>تُحتسب مشاهدات الصفحات والنقرات المسجّلة من المتصفح بدءًا من تفعيل هذا الإصدار.</p>
<?php if (!$metrics): ?><p>لا توجد إحصاءات مسجلة بعد.</p><?php endif; ?>
<ul><?php foreach ($metrics as $entry): ?><li><?=e($metricNames[$entry['metric']] ?? (str_starts_with($entry['metric'],'category:custom:') ? 'التصنيف · '.substr($entry['metric'],16) : $entry['metric']))?> · <?=e($entry['total'])?></li><?php endforeach; ?></ul>
</section>
<section id="comments" class="updates-card"><h2>التعليقات</h2>
<?php if (!$comments): ?><p>لا توجد تعليقات في هذه الصفحة.</p><?php endif; ?>
<?php foreach ($comments as $row): ?>
<article class="updates-card">
<strong><?=e($row['place_name'] ?: 'المكان '.$row['place'])?></strong>
<p><?=e($row['comment'])?></p>
<p><?=e(aliasFor($row['author']))?> · <?=e(when((int)$row['created']))?> · <?=e(statusLabel($row['status']))?></p>
<form method="post" class="tools">
<input type="hidden" name="csrf" value="<?=e($csrf)?>"><input type="hidden" name="op" value="comment">
<input type="hidden" name="id" value="<?=e($row['id'])?>">
<button name="status" value="approved">اعتماد</button><button name="status" value="rejected">رفض</button><button name="status" value="pending">إعادة للمراجعة</button>
</form></article>
<?php endforeach; ?>
</section>
<section id="places" class="updates-card"><h2>الأماكن والمقترحات</h2>
<form method="post" class="updates-card">
<h3>إضافة مكان مباشر</h3>
<input type="hidden" name="csrf" value="<?=e($csrf)?>"><input type="hidden" name="op" value="place">
<label>الاسم<input name="name" required maxlength="80"></label>
<label>القسم<input name="category" list="category-options" maxlength="60"></label>
<label>خط العرض<input name="lat" type="number" min="-90" max="90" step="any" required></label>
<label>خط الطول<input name="lon" type="number" min="-180" max="180" step="any" required></label>
<label>الوصف<textarea name="note" maxlength="500"></textarea></label>
<button>إضافة ونشر</button>
</form>
<?php foreach ($proposals as $row): $point=json_decode($row['point'],true,flags:JSON_THROW_ON_ERROR); ?>
<article class="updates-card"><strong><?=e($row['name'])?></strong>
<p><?=e(aliasFor($row['author']))?> · <?=e(when((int)$row['created']))?> · <?=e(statusLabel($row['status']))?></p>
<form method="post">
<input type="hidden" name="csrf" value="<?=e($csrf)?>"><input type="hidden" name="id" value="<?=e($row['id'])?>">
<label>الاسم<input name="name" required maxlength="80" value="<?=e($row['name'])?>"></label>
<label>القسم<input name="category" list="category-options" maxlength="60" value="<?=e($row['category'])?>"></label>
<label>خط العرض<input name="lat" type="number" min="-90" max="90" step="any" required value="<?=e($point[1])?>"></label>
<label>خط الطول<input name="lon" type="number" min="-180" max="180" step="any" required value="<?=e($point[0])?>"></label>
<label>الوصف<textarea name="note" maxlength="500"><?=e($row['note'])?></textarea></label>
<div class="tools"><button name="status" value="">حفظ التعديل</button>
<button name="status" value="approved">قبول</button><button name="status" value="rejected">رفض أو إلغاء نشر</button>
<input type="hidden" name="op" value="place"></div>
</form></article>
<?php endforeach; ?>
<nav class="tools" aria-label="صفحات المراجعة">
<?php if ($page>1): ?><a href="?action=admin&amp;page=<?=e($page-1)?>#comments">السابق</a><?php endif; ?>
<?php if (count($comments)===30 || count($proposals)===30): ?><a href="?action=admin&amp;page=<?=e($page+1)?>#comments">التالي</a><?php endif; ?>
</nav>
</section>
<section id="categories" class="updates-card"><h2>الأقسام</h2>
<datalist id="category-options"><?php foreach ($categories as $category): ?><option value="<?=e($category)?>"><?php endforeach; ?></datalist>
<ul><?php foreach ($categories as $category): ?><li><?=e($category)?></li><?php endforeach; ?></ul>
<form method="post" class="tools">
<input type="hidden" name="csrf" value="<?=e($csrf)?>"><input type="hidden" name="op" value="category">
<label>اسم القسم<input name="name" maxlength="60" required></label><button>إضافة قسم</button>
</form></section>
<section id="content" class="updates-card"><h2>محتوى الموقع</h2>
<p>اترك الحقل فارغًا للعودة إلى النص الافتراضي.</p>
<form method="post">
<input type="hidden" name="csrf" value="<?=e($csrf)?>"><input type="hidden" name="op" value="content">
<?php foreach (CONTENT_FIELDS as $key=>$label): ?>
<label><?=e($label)?><textarea name="<?=e($key)?>" maxlength="280"><?=e($catalog['content'][$key] ?? '')?></textarea></label>
<?php endforeach; ?>
<button>حفظ المحتوى</button>
</form></section>
</main></body></html>
