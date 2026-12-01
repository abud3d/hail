<?php
declare(strict_types=1);

const CONTENT_FIELDS = [
    'home_title'=>'عنوان الرئيسية', 'home_intro'=>'وصف الرئيسية',
    'more_title'=>'عنوان المزيد', 'more_intro'=>'وصف المزيد',
    'header'=>'اسم الموقع في الهيدر', 'footer'=>'نص التذييل',
];
const METRICS = ['visit', 'home', 'atlas', 'listing', 'trails', 'place', 'saved', 'contribute', 'more',
    'category', 'search', 'directions', 'trip', 'tourism', 'updates', 'install', 'outbound'];

const CATEGORY_METRICS = ['all'=>'الكل','dunes'=>'نفود','faydat'=>'فياض','springs'=>'عين',
    'parks'=>'الحدائق','landmarks'=>'المعالم','lodging'=>'السكن','health'=>'الصحة','shopping'=>'التسوق',
    'restaurants'=>'المطاعم','cafes'=>'المقاهي','valleys'=>'شعيب','mountains'=>'جبال','trails'=>'مسارات','hills'=>'التلال','natural'=>'معالم طبيعية أخرى'];

const MAP_REGIONS = ['hail'=>'حائل','riyadh'=>'الرياض','qassim'=>'القصيم','makkah'=>'مكة المكرمة',
    'northern'=>'الحدود الشمالية','madinah'=>'المدينة المنورة','asir'=>'عسير','bahah'=>'الباحة',
    'tabuk'=>'تبوك','jawf'=>'الجوف','najran'=>'نجران','eastern'=>'الشرقية','jazan'=>'جازان'];

function mapRegion(mixed $value): string {
    if (!is_string($value) || !isset(MAP_REGIONS[$value])) fail(422,'اختر منطقة صحيحة.');
    return $value;
}

function communitySchema(PDO $db): void {
    $db->exec(<<<'SQL'
        ALTER TABLE place_comments ADD COLUMN status TEXT NOT NULL DEFAULT 'approved';
        ALTER TABLE place_comments ADD COLUMN place_name TEXT NOT NULL DEFAULT '';
        ALTER TABLE place_proposals ADD COLUMN category TEXT NOT NULL DEFAULT '';
        CREATE TABLE community_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE community_categories (name TEXT PRIMARY KEY);
        CREATE TABLE community_limits (bucket TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires INTEGER NOT NULL);
        CREATE INDEX community_limits_expiry ON community_limits(expires);
        CREATE INDEX community_comments_status ON place_comments(status,id DESC);
        CREATE INDEX community_proposals_status ON place_proposals(status,id DESC);
        CREATE TABLE community_metrics (day TEXT NOT NULL, metric TEXT NOT NULL, count INTEGER NOT NULL,
            PRIMARY KEY(day,metric));
        SQL);
    query($db, 'INSERT INTO community_settings VALUES (?,?)', ['secret',token()]);
}

function communitySecret(PDO $db): string {
    return (string)query($db, "SELECT value FROM community_settings WHERE key='secret'")->fetchColumn();
}

function aliasFor(string $author): string {
    return 'زائر ' . strtoupper(substr(hash('sha256', 'hail-alias:' . $author), 0, 8));
}

function contributorName(array $row): string {
    return $row['display_name'] !== '' ? $row['display_name'] : aliasFor($row['author']);
}

function contributionContact(array $input): array {
    $rawName = $input['displayName'] ?? '';
    $name = $rawName === '' ? '' : cleanText($rawName,60);
    $email = $input['email'] ?? '';
    if (!is_string($email)) fail(422,'البريد الإلكتروني غير صالح.');
    $email = trim($email);
    if ($email !== '' && (strlen($email)>254 || !filter_var($email,FILTER_VALIDATE_EMAIL))) {
        fail(422,'البريد الإلكتروني غير صالح.');
    }
    return [$name,$email];
}

function clientKey(PDO $db): string {
    return hash_hmac('sha256', $_SERVER['REMOTE_ADDR'] ?? 'unknown', communitySecret($db));
}

function quota(PDO $db, string $kind, int $seconds, int $max): bool {
    $now = time();
    $start = intdiv($now, $seconds) * $seconds;
    $bucket = $kind . ':' . $start . ':' . clientKey($db);
    $result = query($db, 'INSERT INTO community_limits VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE
        SET hits=hits+1 WHERE hits<?', [$bucket, $start + $seconds, $max])->rowCount();
    if (random_int(1, 100) === 1) {
        query($db, 'DELETE FROM community_limits WHERE expires<?', [$now]);
    }
    return $result === 1;
}

function communityProof(PDO $db, ?string $challenge = null): string {
    $timestamp = $challenge === null ? time() : (int)strtok($challenge, '.');
    return $timestamp . '.' . hash_hmac('sha256', 'community:' . $timestamp . ':' . clientKey($db), communitySecret($db));
}

function guardCommunity(PDO $db, array $input): void {
    $proof = $input['proof'] ?? '';
    $age = is_string($proof) ? time() - (int)strtok($proof, '.') : -1;
    if (($input['website'] ?? '') !== '' || $age < 2 || $age > 7200 || !hash_equals(communityProof($db,$proof),$proof)) {
        fail(422, 'تعذّر التحقق من الطلب. أعد تحميل الصفحة وحاول مجددًا.');
    }
    if (!quota($db, 'contribution', 600, 12)) fail(429, 'بلغت حد المساهمات المؤقت. حاول مجددًا بعد دقائق.');
}

function publicCommunity(PDO $db): array {
    $places = query($db, "SELECT id,name,note,point,category,region FROM place_proposals WHERE status='approved' ORDER BY id")->fetchAll();
    foreach ($places as &$place) $place['point'] = json_decode($place['point'], true, flags: JSON_THROW_ON_ERROR);
    unset($place);
    $settings = array_column(query($db, "SELECT key,value FROM community_settings WHERE key<>'secret'")->fetchAll(), 'value', 'key');
    $edits = array_map(static fn ($value) => json_decode($value,true,flags:JSON_THROW_ON_ERROR),
        array_column(query($db,'SELECT place,data FROM community_place_edits')->fetchAll(),'data','place'));
    return ['places'=>$places, 'placeEdits'=>$edits, 'content'=>$settings, 'proof'=>communityProof($db),
        'categories'=>query($db, 'SELECT name FROM community_categories ORDER BY name')->fetchAll(PDO::FETCH_COLUMN)];
}

function adminUrl(string $view, array $params = []): string {
    $region = $_GET['region'] ?? '';
    if (is_string($region) && isset(MAP_REGIONS[$region]) && $region !== 'hail') $params += ['region'=>$region];
    return '?'.http_build_query(['action'=>'admin','view'=>$view]+$params);
}

function admin(PDO $db, string $state, string $method): never {
    $hash = getenv('HAIL_ADMIN_HASH') ?: trim((string)@file_get_contents($state . '/admin.hash', length:256));
    $name = $_SERVER['PHP_AUTH_USER'] ?? '';
    $password = $_SERVER['PHP_AUTH_PW'] ?? '';
    if ($name === '' && preg_match('/^Basic (.+)$/i', $_SERVER['HTTP_AUTHORIZATION'] ?? '', $auth)) {
        [$name,$password] = array_pad(explode(':', (string)base64_decode($auth[1], true), 2), 2, '');
    }
    if (!$hash) fail(503,'اضبط كلمة مرور الإدارة في دليل الحالة أولًا.');
    if (!quota($db, 'admin', 300, 120)) fail(429,'أعد المحاولة بعد دقائق.');
    if ($name !== 'admin' || strlen($password)>200 || !password_verify($password,$hash)) {
        header('WWW-Authenticate: Basic realm="Tourism Guide Admin", charset="UTF-8"');
        fail(401,'يلزم تسجيل دخول الإدارة.');
    }

    $csrf = hash_hmac('sha256', 'admin:' . $hash, communitySecret($db));
    if ($method === 'POST') {
        if (!is_string($_POST['csrf'] ?? null) || !hash_equals($csrf,$_POST['csrf'])) fail(403,'الطلب غير صالح.');
        $op = $_POST['op'] ?? '';
        $id = filter_var($_POST['id'] ?? null, FILTER_VALIDATE_INT, ['options'=>['min_range'=>1]]);
        if ($op === 'comment') {
            $status = $_POST['status'] ?? '';
            if (!$id || !in_array($status,['approved','rejected','pending'],true)) fail(422,'حالة المراجعة غير صالحة.');
            query($db,'UPDATE place_comments SET status=? WHERE id=?',[$status,$id]);
        } elseif ($op === 'category') {
            query($db,'INSERT OR IGNORE INTO community_categories VALUES (?)',[cleanText($_POST['name'] ?? null,60)]);
        } elseif ($op === 'place') {
            $point = coordinates([filter_var($_POST['lon'] ?? null,FILTER_VALIDATE_FLOAT),
                filter_var($_POST['lat'] ?? null,FILTER_VALIDATE_FLOAT)]);
            $title = cleanText($_POST['name'] ?? null,80);
            $note = trim((string)($_POST['note'] ?? ''));
            $category = trim((string)($_POST['category'] ?? ''));
            $region = mapRegion($_POST['region'] ?? 'hail');
            if ($note !== '') $note = cleanText($note,500);
            if ($category !== '') $category = cleanText($category,60);
            if ($id) {
                $status = $_POST['status'] ?? '';
                if (!in_array($status,['','approved','rejected'],true)) fail(422,'حالة المراجعة غير صالحة.');
                query($db,"UPDATE place_proposals SET name=?,note=?,point=?,category=?,region=?,status=COALESCE(NULLIF(?,''),status) WHERE id=?",
                    [$title,$note,encode($point),$category,$region,$status,$id]);
            } else {
                $author = hash('sha256','hail-local-admin');
                query($db,'INSERT OR IGNORE INTO review_users VALUES (?)',[$author]);
                query($db,"INSERT INTO place_proposals(author,name,note,point,created,status,category,region) VALUES (?,?,?,?,?,'approved',?,?)",
                    [$author,$title,$note,encode($point),time(),$category,$region]);
            }
        } elseif ($op === 'catalog-edit') {
            $place = placeId($_POST['place'] ?? null);
            $title = cleanText($_POST['name'] ?? null,190);
            $description = trim((string)($_POST['description'] ?? ''));
            if ($description !== '') $description = cleanText($description,2000);
            $raw = preg_split('/\R/u',trim((string)($_POST['categories'] ?? '')));
            $categories = array_values(array_unique(array_map(static fn ($value) => cleanText($value,80),
                array_filter($raw ?: [],static fn ($value) => trim($value) !== ''))));
            if (count($categories)>12) fail(422,'أدخل حتى ١٢ تصنيفًا.');
            $point = null;
            if (isset($_POST['lon'],$_POST['lat'])) {
                $point = coordinates([filter_var($_POST['lon'],FILTER_VALIDATE_FLOAT),
                    filter_var($_POST['lat'],FILTER_VALIDATE_FLOAT)]);
            }
            if (str_starts_with($place,'managed-')) {
                if (count($categories)>1) fail(422,'اختر قسمًا واحدًا لهذا المكان.');
                if (!$point) fail(422,'إحداثيات المكان مطلوبة.');
                query($db,"UPDATE place_proposals SET name=?,note=?,category=?,point=? WHERE id=? AND status='approved'",
                    [$title,$description,$categories[0] ?? '',encode($point),substr($place,8)]);
            } else {
                query($db,'INSERT INTO community_place_edits VALUES (?,?) ON CONFLICT(place) DO UPDATE SET data=excluded.data',
                    [$place,encode(['name'=>$title,'description'=>$description,'categories'=>$categories,'point'=>$point])]);
            }
        } elseif ($op === 'content') {
            $db->beginTransaction();
            try {
                foreach (CONTENT_FIELDS as $key=>$label) {
                    $value = trim((string)($_POST[$key] ?? ''));
                    if ($value === '') query($db,'DELETE FROM community_settings WHERE key=?',[$key]);
                    else query($db,'INSERT INTO community_settings VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
                        [$key,cleanText($value,280)]);
                }
                $db->commit();
            } catch (Throwable $error) {
                $db->rollBack();
                throw $error;
            }
        } else fail(422,'الإجراء غير صالح.');
        $view = match ($op) {
            'comment'=>'comments', 'place'=>$id ? 'places' : 'add-place',
            'category'=>'categories', 'content'=>'content', 'catalog-edit'=>'catalog',
        };
        $params = $op === 'catalog-edit' ? ['saved'=>1,'place'=>$place] : ['saved'=>1];
        header('Location: '.adminUrl($view,$params),true,303);
        exit;
    }
    if ($method !== 'GET') fail(405,'طريقة الطلب غير مدعومة.');
    header('Content-Type: text/html; charset=utf-8');
    header("Content-Security-Policy: default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self' https://www.google.com https://*.googleusercontent.com; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
    require __DIR__ . '/admin-view.php';
    exit;
}
