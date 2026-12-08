/**
 * WarisMu Transactional Email Service — Google Apps Script Web App (Gmail MailApp)
 *
 * Arsitektur:
 *   WarisMu Backend (Vercel / Node.js) --[POST JSON + HMAC-SHA256]--> Google Apps Script Web App
 *                                      --[MailApp.sendEmail]--------> Gmail -> Email Pengguna
 *
 * Akun Google Pemilik & Pengirim Resmi WAJIB:
 *   warisanmu12@gmail.com (Execute as: Me — JANGAN dideploy dengan Gmail pribadi pengembang)
 *
 * Script Properties WAJIB (Project Settings -> Script Properties):
 *   - GOOGLE_APPS_SCRIPT_SECRET : Shared secret acak minimal 32 karakter (identik dengan env backend)
 *   - APP_BASE_URL              : URL publik aplikasi WarisMu tanpa slash akhir (mis. https://warismu.vercel.app)
 *
 * Script Properties OPSIONAL:
 *   - OFFICIAL_SENDER_EMAIL            : Alamat akun pengirim resmi (default: warisanmu12@gmail.com)
 *   - ALLOWED_APP_ORIGINS              : Daftar origin dipisah koma yang boleh dipakai sebagai override appBaseUrl
 *                                        (mis. https://warismu.vercel.app,https://warismu-staging.vercel.app)
 *   - SENDER_NAME                      : Nama pengirim email (default: WarisMu)
 *   - CONTACT_RECIPIENT_EMAIL          : Alamat penerima resmi formulir kontak (default: warisanmu12@gmail.com)
 *   - RATE_LIMIT_PER_RECIPIENT_PER_15M : Maks email per penerima per 15 menit (default: 5)
 *   - RATE_LIMIT_GLOBAL_PER_MINUTE     : Maks email global per menit (default: 20)
 *
 * Catatan Keamanan:
 *   - JANGAN menaruh secret/kredensial langsung di file ini.
 *   - JANGAN pernah mencatat token verifikasi/reset, secret, atau tautan token utuh ke log.
 *   - Deploy sebagai Web App: "Execute as: Me", "Who has access: Anyone" (proteksi autentikasi
 *     dilakukan melalui verifikasi HMAC-SHA256 + timestamp + nonce anti-replay di doPost).
 */

var PROTOCOL_VERSION = 'v1';
var MAX_PAYLOAD_BYTES = 32768;
var MAX_CLOCK_SKEW_MS = 5 * 60 * 1000; // 5 menit
var NONCE_TTL_SECONDS = 600; // 10 menit
var DEFAULT_SENDER_NAME = 'WarisMu';
var DEFAULT_OFFICIAL_SENDER_EMAIL = 'warisanmu12@gmail.com';
var DEFAULT_CONTACT_RECIPIENT = 'warisanmu12@gmail.com';
var DEFAULT_VERIFY_TTL_HOURS = 24;
var DEFAULT_RESET_TTL_MINUTES = 30;
var DEFAULT_RECIPIENT_LIMIT_15M = 5;
var DEFAULT_GLOBAL_LIMIT_1M = 20;

var ALLOWED_TYPES = {
  verification: true,
  password_reset: true,
  contact: true,
};

var EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
var TOKEN_HEX_REGEX = /^[a-f0-9]{64}$/i;
var NONCE_REGEX = /^[a-zA-Z0-9_-]{16,64}$/;

/**
 * Endpoint GET ditolak dengan pesan aman tanpa membocorkan konfigurasi.
 */
function doGet() {
  return jsonResponse_({
    ok: false,
    status: 405,
    code: 'METHOD_NOT_ALLOWED',
    error: 'Gunakan metode POST terautentikasi.',
  });
}

/**
 * Endpoint POST utama yang dipanggil oleh backend WarisMu.
 * Google Apps Script tidak mengekspos custom HTTP headers pada event `e`,
 * sehingga autentikasi dilakukan dengan tanda tangan HMAC-SHA256 di payload JSON.
 */
function doPost(e) {
  try {
    var config = readConfig_();
    if (!config.ok) {
      logSafe_('CONFIG_ERROR', { code: config.code });
      return jsonResponse_({
        ok: false,
        status: 500,
        code: config.code,
        error: config.error,
      });
    }

    // 0. Pastikan Web App dijalankan menggunakan akun resmi WarisMu (warisanmu12@gmail.com)
    var effectiveSender = getEffectiveSenderEmail_();
    if (effectiveSender && effectiveSender !== config.officialSenderEmail) {
      logSafe_('WRONG_SENDER_ACCOUNT', {
        expectedDomain: config.officialSenderEmail.split('@')[1] || 'unknown',
      });
      return jsonResponse_({
        ok: false,
        status: 403,
        code: 'WRONG_SENDER_ACCOUNT',
        error:
          'Google Apps Script wajib dideploy dan dijalankan menggunakan akun resmi ' +
          config.officialSenderEmail +
          '.',
      });
    }

    var rawBody = e && e.postData && typeof e.postData.contents === 'string'
      ? e.postData.contents
      : '';
    if (!rawBody) {
      return jsonResponse_({
        ok: false,
        status: 400,
        code: 'EMPTY_PAYLOAD',
        error: 'Payload permintaan tidak boleh kosong.',
      });
    }
    if (rawBody.length > MAX_PAYLOAD_BYTES) {
      return jsonResponse_({
        ok: false,
        status: 413,
        code: 'PAYLOAD_TOO_LARGE',
        error: 'Ukuran payload melebihi batas yang diizinkan.',
      });
    }

    var payload;
    try {
      payload = JSON.parse(rawBody);
    } catch (_parseErr) {
      return jsonResponse_({
        ok: false,
        status: 400,
        code: 'INVALID_JSON',
        error: 'Payload bukan JSON yang valid.',
      });
    }

    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return jsonResponse_({
        ok: false,
        status: 400,
        code: 'INVALID_PAYLOAD',
        error: 'Struktur payload tidak valid.',
      });
    }

    // 1. Verifikasi autentikasi HMAC-SHA256 + timestamp + anti-replay nonce
    var authCheck = verifyRequestAuth_(payload, config.secret);
    if (!authCheck.ok) {
      logSafe_('AUTH_REJECTED', { code: authCheck.code });
      return jsonResponse_({
        ok: false,
        status: authCheck.status,
        code: authCheck.code,
        error: authCheck.error,
      });
    }

    // 2. Validasi jenis email & penerima
    var type = normalizeSingleLine_(payload.type).toLowerCase();
    if (!ALLOWED_TYPES[type]) {
      return jsonResponse_({
        ok: false,
        status: 400,
        code: 'INVALID_EMAIL_TYPE',
        error: 'Jenis email tidak didukung.',
      });
    }

    var to = normalizeSingleLine_(payload.to).toLowerCase();
    if (!isValidEmail_(to)) {
      return jsonResponse_({
        ok: false,
        status: 400,
        code: 'INVALID_RECIPIENT',
        error: 'Format alamat email penerima tidak valid.',
      });
    }

    if (type === 'contact' && to !== config.contactRecipient) {
      logSafe_('CONTACT_TARGET_BLOCKED', { type: type });
      return jsonResponse_({
        ok: false,
        status: 403,
        code: 'FORBIDDEN_CONTACT_RECIPIENT',
        error: 'Alamat penerima kontak tidak diizinkan.',
      });
    }

    // 3. Pembatasan frekuensi pengiriman (rate limiting via CacheService)
    var rateCheck = checkRateLimits_(type, to, config);
    if (!rateCheck.ok) {
      logSafe_('RATE_LIMITED', { type: type, code: rateCheck.code });
      return jsonResponse_({
        ok: false,
        status: 429,
        code: rateCheck.code,
        error: rateCheck.error,
      });
    }

    // 4. Pemeriksaan sisa kuota MailApp sebelum mengirim
    var remainingQuota = getRemainingQuotaSafe_();
    if (remainingQuota !== null && remainingQuota <= 0) {
      logSafe_('QUOTA_EXCEEDED', { type: type, remainingQuota: remainingQuota });
      return jsonResponse_({
        ok: false,
        status: 429,
        code: 'EMAIL_QUOTA_EXCEEDED',
        error: 'Kuota pengiriman email harian telah habis.',
      });
    }

    // 5. Susun konten email profesional WarisMu sesuai jenis
    var built = buildEmailMessage_(type, payload, config);
    if (!built.ok) {
      return jsonResponse_({
        ok: false,
        status: built.status || 400,
        code: built.code,
        error: built.error,
      });
    }

    // 6. Kirim email melalui Gmail MailApp
    var mailOptions = {
      to: to,
      subject: built.subject,
      body: built.textBody,
      htmlBody: built.htmlBody,
      name: config.senderName,
    };
    if (built.replyTo && isValidEmail_(built.replyTo)) {
      mailOptions.replyTo = built.replyTo;
    }

    MailApp.sendEmail(mailOptions);

    var quotaAfter = getRemainingQuotaSafe_();
    var messageId = 'gas-' + Date.now() + '-' + String(payload.auth.nonce).slice(0, 12);

    logSafe_('EMAIL_SENT', {
      type: type,
      recipientDomain: to.split('@')[1] || 'unknown',
      remainingQuota: quotaAfter,
    });

    return jsonResponse_({
      ok: true,
      status: 200,
      provider: 'google_apps_script',
      type: type,
      messageId: messageId,
      senderEmail: effectiveSender || config.officialSenderEmail,
      remainingQuota: quotaAfter,
    });
  } catch (err) {
    logSafe_('UNHANDLED_ERROR', {
      name: err && err.name ? String(err.name).slice(0, 60) : 'Error',
    });
    return jsonResponse_({
      ok: false,
      status: 500,
      code: 'EMAIL_SEND_FAILED',
      error: 'Gagal memproses pengiriman email pada layanan Google Apps Script.',
    });
  }
}

/**
 * Fungsi utilitas untuk dijalankan manual oleh pemilik akun dari Apps Script Editor
 * guna memeriksa sisa kuota harian Gmail MailApp dan kelengkapan Script Properties.
 */
function checkEmailQuota() {
  var config = readConfig_();
  var quota = getRemainingQuotaSafe_();
  var effectiveSender = getEffectiveSenderEmail_();
  var expectedSender = config.officialSenderEmail || DEFAULT_OFFICIAL_SENDER_EMAIL;
  var summary = {
    configured: config.ok,
    configError: config.ok ? null : config.code,
    hasSecret: Boolean(config.ok && config.secret && config.secret.length >= 32),
    appBaseUrl: config.appBaseUrl || null,
    allowedAppOrigins: config.allowedOrigins ? Object.keys(config.allowedOrigins) : [],
    senderName: config.senderName || DEFAULT_SENDER_NAME,
    expectedOfficialSender: expectedSender,
    effectiveSenderEmail: effectiveSender || '(belum terbaca — pastikan otorisasi akun sudah selesai)',
    senderAccountMatches: effectiveSender === expectedSender,
    contactRecipient: config.contactRecipient || DEFAULT_CONTACT_RECIPIENT,
    remainingDailyQuota: quota,
  };
  Logger.log(JSON.stringify(summary, null, 2));
  return summary;
}

// ============================================================================
// KONFIGURASI & KEAMANAN
// ============================================================================

function readConfig_() {
  var props = PropertiesService.getScriptProperties();
  var secret = String(props.getProperty('GOOGLE_APPS_SCRIPT_SECRET') || '').trim();
  if (!secret || secret.length < 32) {
    return {
      ok: false,
      code: 'SCRIPT_SECRET_NOT_CONFIGURED',
      error: 'Konfigurasi secret layanan email pada Script Properties belum lengkap.',
    };
  }

  var appBaseUrl = sanitizeBaseUrl_(props.getProperty('APP_BASE_URL'));
  if (!appBaseUrl) {
    return {
      ok: false,
      code: 'SCRIPT_APP_URL_NOT_CONFIGURED',
      error: 'Konfigurasi APP_BASE_URL pada Script Properties belum valid.',
    };
  }

  var allowedOriginsRaw = String(props.getProperty('ALLOWED_APP_ORIGINS') || '');
  var allowedOrigins = {};
  var primaryOrigin = extractOrigin_(appBaseUrl);
  if (primaryOrigin) allowedOrigins[primaryOrigin] = true;

  var parts = allowedOriginsRaw.split(',');
  for (var i = 0; i < parts.length; i++) {
    var candidateOrigin = extractOrigin_(sanitizeBaseUrl_(parts[i]));
    if (candidateOrigin) allowedOrigins[candidateOrigin] = true;
  }

  var senderName = normalizeSingleLine_(props.getProperty('SENDER_NAME')) || DEFAULT_SENDER_NAME;
  var officialSenderProp = normalizeSingleLine_(props.getProperty('OFFICIAL_SENDER_EMAIL')).toLowerCase();
  var officialSenderEmail = isValidEmail_(officialSenderProp)
    ? officialSenderProp
    : DEFAULT_OFFICIAL_SENDER_EMAIL;
  var contactProp = normalizeSingleLine_(props.getProperty('CONTACT_RECIPIENT_EMAIL')).toLowerCase();
  var contactRecipient = isValidEmail_(contactProp) ? contactProp : DEFAULT_CONTACT_RECIPIENT;

  var recipientLimit = parsePositiveInt_(
    props.getProperty('RATE_LIMIT_PER_RECIPIENT_PER_15M'),
    DEFAULT_RECIPIENT_LIMIT_15M,
    1,
    100
  );
  var globalLimit = parsePositiveInt_(
    props.getProperty('RATE_LIMIT_GLOBAL_PER_MINUTE'),
    DEFAULT_GLOBAL_LIMIT_1M,
    1,
    200
  );

  return {
    ok: true,
    secret: secret,
    appBaseUrl: appBaseUrl,
    allowedOrigins: allowedOrigins,
    senderName: senderName,
    officialSenderEmail: officialSenderEmail,
    contactRecipient: contactRecipient,
    recipientLimit15m: recipientLimit,
    globalLimit1m: globalLimit,
  };
}

function verifyRequestAuth_(payload, secret) {
  var auth = payload.auth;
  if (!auth || typeof auth !== 'object' || Array.isArray(auth)) {
    return {
      ok: false,
      status: 401,
      code: 'UNAUTHORIZED',
      error: 'Autentikasi permintaan tidak ditemukan.',
    };
  }

  var version = String(auth.version || '').trim();
  var timestamp = Number(auth.timestamp);
  var nonce = String(auth.nonce || '').trim();
  var signature = String(auth.signature || '').trim().toLowerCase();

  if (version !== PROTOCOL_VERSION || !isFinite(timestamp) || !NONCE_REGEX.test(nonce) || !/^[a-f0-9]{64}$/.test(signature)) {
    return {
      ok: false,
      status: 401,
      code: 'UNAUTHORIZED',
      error: 'Format kredensial autentikasi tidak valid.',
    };
  }

  var now = Date.now();
  if (Math.abs(now - timestamp) > MAX_CLOCK_SKEW_MS) {
    return {
      ok: false,
      status: 401,
      code: 'REQUEST_EXPIRED',
      error: 'Stempel waktu permintaan sudah kedaluwarsa.',
    };
  }

  var canonical = buildCanonicalString_(payload, version, timestamp, nonce);
  var expectedSig = computeHmacSha256Hex_(canonical, secret);
  if (!constantTimeEqual_(signature, expectedSig)) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_SIGNATURE',
      error: 'Tanda tangan autentikasi tidak valid.',
    };
  }

  // Anti-replay: tolak nonce yang sudah pernah digunakan dalam jendela aktif
  var cache = CacheService.getScriptCache();
  var nonceKey = 'warismu_nonce_' + nonce;
  if (cache.get(nonceKey)) {
    return {
      ok: false,
      status: 401,
      code: 'REPLAY_DETECTED',
      error: 'Permintaan duplikat ditolak.',
    };
  }
  cache.put(nonceKey, '1', NONCE_TTL_SECONDS);

  return { ok: true };
}

function buildCanonicalString_(payload, version, timestamp, nonce) {
  var type = normalizeSingleLine_(payload.type).toLowerCase();
  var to = normalizeSingleLine_(payload.to).toLowerCase();
  var token = String(payload.token || '').trim();
  var appBaseUrl = String(payload.appBaseUrl || '').trim();
  var replyTo = normalizeSingleLine_(payload.replyTo).toLowerCase();
  var subject = normalizeSingleLine_(payload.subject);

  return [
    version,
    String(Math.floor(timestamp)),
    nonce,
    type,
    to,
    token,
    appBaseUrl,
    replyTo,
    subject,
  ].join('\n');
}

function checkRateLimits_(type, to, config) {
  var cache = CacheService.getScriptCache();
  var nowSec = Math.floor(Date.now() / 1000);

  // 1. Batas global per menit
  var minBucket = Math.floor(nowSec / 60);
  var globalKey = 'warismu_rl_g_' + minBucket;
  var globalCount = Number(cache.get(globalKey) || '0');
  if (globalCount >= config.globalLimit1m) {
    return {
      ok: false,
      code: 'EMAIL_PROVIDER_RATE_LIMITED',
      error: 'Batas pengiriman email per menit tercapai. Silakan coba lagi sebentar.',
    };
  }

  // 2. Batas per penerima per 15 menit (kecuali kontak yang sudah dibatasi di backend & menuju 1 inbox tim)
  if (type !== 'contact') {
    var recBucket = Math.floor(nowSec / 900);
    var toHash = computeSha256Hex_(to).slice(0, 24);
    var recKey = 'warismu_rl_r_' + toHash + '_' + recBucket;
    var recCount = Number(cache.get(recKey) || '0');
    if (recCount >= config.recipientLimit15m) {
      return {
        ok: false,
        code: 'EMAIL_PROVIDER_RATE_LIMITED',
        error: 'Terlalu banyak pengiriman email ke alamat tujuan dalam waktu singkat.',
      };
    }
    cache.put(recKey, String(recCount + 1), 960);
  }

  cache.put(globalKey, String(globalCount + 1), 120);
  return { ok: true };
}

function resolveTrustedAppBaseUrl_(requestedBaseUrl, config) {
  var candidate = sanitizeBaseUrl_(requestedBaseUrl);
  if (!candidate) return config.appBaseUrl;

  var origin = extractOrigin_(candidate);
  if (origin && config.allowedOrigins[origin]) {
    return candidate;
  }
  return config.appBaseUrl;
}

// ============================================================================
// TEMPLATE EMAIL WARISMU
// ============================================================================

function buildEmailMessage_(type, payload, config) {
  if (type === 'verification') {
    var verifyToken = String(payload.token || '').trim();
    if (!TOKEN_HEX_REGEX.test(verifyToken)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_TOKEN',
        error: 'Format token verifikasi tidak valid.',
      };
    }
    var baseVerify = resolveTrustedAppBaseUrl_(payload.appBaseUrl, config);
    var ttlHours = parsePositiveInt_(payload.ttlHours, DEFAULT_VERIFY_TTL_HOURS, 1, 168);
    var recipientNameV = normalizeSingleLine_(payload.recipientName) || 'Sahabat WarisMu';
    var verifyLink = baseVerify + '/#/verifikasi-email?token=' + encodeURIComponent(verifyToken);

    var subjectV = 'Verifikasi Alamat Email Akun WarisMu Anda';
    var htmlBodyV = wrapWarisMuHtml_({
      title: 'Verifikasi Email Akun WarisMu',
      greetingHtml: 'Assalamualaikum <strong>' + escapeHtml_(recipientNameV) + '</strong>,',
      mainParagraph:
        'Terima kasih telah mendaftar di WarisMu. Untuk mengaktifkan akun Anda dan menyimpan riwayat konsultasi faraid secara aman, silakan verifikasi alamat email Anda melalui tombol di bawah ini:',
      buttonText: 'Verifikasi Email Sekarang',
      actionUrl: verifyLink,
      expiryNote: 'Tautan verifikasi ini berlaku selama ' + ttlHours + ' jam dan hanya dapat digunakan satu kali.',
      ignoreNote: 'Jika Anda tidak merasa mendaftar di WarisMu, abaikan pesan email ini dengan aman.',
    });
    var textBodyV = [
      'Assalamualaikum ' + recipientNameV + ',',
      '',
      'Terima kasih telah mendaftar di WarisMu.',
      'Silakan buka tautan berikut untuk memverifikasi email akun WarisMu Anda (berlaku ' + ttlHours + ' jam, hanya dapat digunakan satu kali):',
      verifyLink,
      '',
      'Jika Anda tidak merasa mendaftar di WarisMu, abaikan pesan email ini dengan aman.',
    ].join('\n');

    return {
      ok: true,
      subject: subjectV,
      htmlBody: htmlBodyV,
      textBody: textBodyV,
      replyTo: '',
    };
  }

  if (type === 'password_reset') {
    var resetToken = String(payload.token || '').trim();
    if (!TOKEN_HEX_REGEX.test(resetToken)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_TOKEN',
        error: 'Format token reset password tidak valid.',
      };
    }
    var baseReset = resolveTrustedAppBaseUrl_(payload.appBaseUrl, config);
    var ttlMinutes = parsePositiveInt_(payload.ttlMinutes, DEFAULT_RESET_TTL_MINUTES, 5, 1440);
    var recipientNameR = normalizeSingleLine_(payload.recipientName) || 'Sahabat WarisMu';
    var resetLink = baseReset + '/#/reset-password?token=' + encodeURIComponent(resetToken);

    var subjectR = 'Permintaan Pengaturan Ulang Password WarisMu';
    var htmlBodyR = wrapWarisMuHtml_({
      title: 'Atur Ulang Password WarisMu',
      greetingHtml: 'Assalamualaikum <strong>' + escapeHtml_(recipientNameR) + '</strong>,',
      mainParagraph:
        'Kami menerima permintaan untuk mengatur ulang password akun WarisMu Anda. Klik tombol di bawah ini untuk membuat password baru:',
      buttonText: 'Atur Ulang Password',
      actionUrl: resetLink,
      expiryNote:
        'Demi keamanan akun Anda, tautan ini hanya berlaku selama ' + ttlMinutes + ' menit dan hanya dapat digunakan satu kali.',
      ignoreNote:
        'Jika Anda tidak merasa meminta pengaturan ulang password di WarisMu, abaikan pesan email ini dengan aman. Password akun Anda tidak akan berubah.',
    });
    var textBodyR = [
      'Assalamualaikum ' + recipientNameR + ',',
      '',
      'Kami menerima permintaan untuk mengatur ulang password akun WarisMu Anda.',
      'Buka tautan berikut untuk membuat password baru (berlaku ' + ttlMinutes + ' menit, hanya dapat digunakan satu kali):',
      resetLink,
      '',
      'Jika Anda tidak merasa meminta pengaturan ulang password di WarisMu, abaikan pesan email ini dengan aman.',
    ].join('\n');

    return {
      ok: true,
      subject: subjectR,
      htmlBody: htmlBodyR,
      textBody: textBodyR,
      replyTo: '',
    };
  }

  // type === 'contact'
  var senderName = normalizeSingleLine_(payload.senderName);
  var senderEmail = normalizeSingleLine_(payload.replyTo || payload.senderEmail).toLowerCase();
  var topic = normalizeSingleLine_(payload.topic) || 'Pertanyaan umum seputar faraid';
  var message = String(payload.message || '').trim();
  var sentAtLabel = normalizeSingleLine_(payload.sentAtLabel) || new Date().toISOString();

  if (!senderName || senderName.length < 2 || !isValidEmail_(senderEmail) || !message || message.length > 2000) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_CONTACT_PAYLOAD',
      error: 'Data pesan kontak tidak lengkap atau tidak valid.',
    };
  }

  var subjectC = '[WarisMu Kontak] ' + topic.slice(0, 120) + ' — ' + senderName.slice(0, 80);
  var htmlBodyC = buildContactHtml_({
    subject: subjectC,
    topic: topic,
    senderName: senderName,
    senderEmail: senderEmail,
    sentAtLabel: sentAtLabel,
    message: message,
  });
  var textBodyC = [
    'WARISMU — PESAN & KELUHAN PENGUNJUNG',
    '======================================',
    'Topik       : ' + topic,
    'Pengirim    : ' + senderName,
    'Email Balas : ' + senderEmail,
    'Waktu Kirim : ' + sentAtLabel,
    '',
    'Isi Pesan / Keluhan:',
    message,
    '',
    'Balas langsung email ini untuk menghubungi ' + senderEmail + '.',
  ].join('\n');

  return {
    ok: true,
    subject: subjectC,
    htmlBody: htmlBodyC,
    textBody: textBodyC,
    replyTo: senderEmail,
  };
}

function wrapWarisMuHtml_(opts) {
  var safeUrl = escapeHtml_(opts.actionUrl);
  return [
    '<!DOCTYPE html>',
    '<html lang="id">',
    '<head>',
    '  <meta charset="UTF-8" />',
    '  <title>' + escapeHtml_(opts.title) + '</title>',
    '</head>',
    '<body style="margin:0;padding:0;background-color:#F7F6F2;font-family:\'Plus Jakarta Sans\',Arial,sans-serif;color:#1C2421;">',
    '  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F6F2;padding:32px 16px;">',
    '    <tr>',
    '      <td align="center">',
    '        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:540px;background-color:#FFFFFF;border:1px solid #E2E8E4;border-radius:20px;padding:36px 32px;">',
    '          <tr>',
    '            <td>',
    '              <p style="margin:0 0 8px 0;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#286B56;">',
    '                WARISMU — ASISTEN WARIS ISLAM',
    '              </p>',
    '              <h1 style="margin:0 0 16px 0;font-size:22px;line-height:1.3;color:#163F35;">',
    '                ' + escapeHtml_(opts.title),
    '              </h1>',
    '              <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;color:#37423D;">',
    '                ' + opts.greetingHtml,
    '              </p>',
    '              <p style="margin:0 0 24px 0;font-size:14px;line-height:1.6;color:#37423D;">',
    '                ' + escapeHtml_(opts.mainParagraph),
    '              </p>',
    '              <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 24px 0;">',
    '                <tr>',
    '                  <td style="border-radius:12px;background-color:#163F35;">',
    '                    <a href="' + safeUrl + '" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 26px;font-size:13px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:12px;">',
    '                      ' + escapeHtml_(opts.buttonText),
    '                    </a>',
    '                  </td>',
    '                </tr>',
    '              </table>',
    '              <p style="margin:0 0 12px 0;font-size:12px;line-height:1.5;color:#5C6B64;">',
    '                ' + escapeHtml_(opts.expiryNote),
    '              </p>',
    '              <p style="margin:0 0 20px 0;font-size:12px;line-height:1.5;color:#5C6B64;word-break:break-all;">',
    '                Jika tombol di atas tidak berfungsi, salin dan buka tautan berikut di peramban Anda:<br />',
    '                <a href="' + safeUrl + '" style="color:#163F35;">' + safeUrl + '</a>',
    '              </p>',
    '              <hr style="border:none;border-top:1px solid #E8ECE9;margin:20px 0;" />',
    '              <p style="margin:0;font-size:11px;line-height:1.5;color:#7A8A82;">',
    '                ' + escapeHtml_(opts.ignoreNote),
    '              </p>',
    '            </td>',
    '          </tr>',
    '        </table>',
    '      </td>',
    '    </tr>',
    '  </table>',
    '</body>',
    '</html>',
  ].join('\n');
}

function buildContactHtml_(opts) {
  var safeName = escapeHtml_(opts.senderName);
  var safeEmail = escapeHtml_(opts.senderEmail);
  var safeTopic = escapeHtml_(opts.topic);
  var safeMessage = escapeHtml_(opts.message).replace(/\r?\n/g, '<br />');
  return [
    '<!DOCTYPE html>',
    '<html lang="id">',
    '<head>',
    '  <meta charset="UTF-8" />',
    '  <title>' + escapeHtml_(opts.subject) + '</title>',
    '</head>',
    '<body style="margin:0;padding:0;background-color:#F7F6F2;font-family:\'Plus Jakarta Sans\',Arial,sans-serif;color:#1C2421;">',
    '  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F6F2;padding:32px 16px;">',
    '    <tr>',
    '      <td align="center">',
    '        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background-color:#FFFFFF;border:1px solid #E2E8E4;border-radius:20px;padding:32px;">',
    '          <tr>',
    '            <td>',
    '              <p style="margin:0 0 8px 0;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#286B56;">',
    '                WARISMU — PESAN &amp; KELUHAN PENGUNJUNG',
    '              </p>',
    '              <h1 style="margin:0 0 18px 0;font-size:20px;line-height:1.35;color:#163F35;">',
    '                ' + safeTopic,
    '              </h1>',
    '              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F6F8F7;border:1px solid #E2E8E4;border-radius:12px;padding:16px;margin-bottom:20px;font-size:13px;line-height:1.6;">',
    '                <tr>',
    '                  <td style="padding:3px 0;color:#5C6B64;width:110px;font-weight:700;">Pengirim</td>',
    '                  <td style="padding:3px 0;color:#163F35;font-weight:700;">' + safeName + '</td>',
    '                </tr>',
    '                <tr>',
    '                  <td style="padding:3px 0;color:#5C6B64;font-weight:700;">Email Balas</td>',
    '                  <td style="padding:3px 0;color:#163F35;"><a href="mailto:' + safeEmail + '" style="color:#163F35;">' + safeEmail + '</a></td>',
    '                </tr>',
    '                <tr>',
    '                  <td style="padding:3px 0;color:#5C6B64;font-weight:700;">Waktu Kirim</td>',
    '                  <td style="padding:3px 0;color:#37423D;">' + escapeHtml_(opts.sentAtLabel) + '</td>',
    '                </tr>',
    '              </table>',
    '              <p style="margin:0 0 8px 0;font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#5C6B64;">',
    '                Isi Pesan / Keluhan',
    '              </p>',
    '              <div style="padding:16px 18px;background-color:#FBFCF9;border:1px solid #E2E8E4;border-radius:12px;font-size:14px;line-height:1.65;color:#1C2421;">',
    '                ' + safeMessage,
    '              </div>',
    '              <hr style="border:none;border-top:1px solid #E8ECE9;margin:24px 0 16px 0;" />',
    '              <p style="margin:0;font-size:11px;line-height:1.5;color:#7A8A82;">',
    '                Pesan ini dikirim melalui formulir Kontak resmi WarisMu. Anda dapat langsung membalas email ini untuk menghubungi pengirim (' + safeEmail + ').',
    '              </p>',
    '            </td>',
    '          </tr>',
    '        </table>',
    '      </td>',
    '    </tr>',
    '  </table>',
    '</body>',
    '</html>',
  ].join('\n');
}

// ============================================================================
// UTILITAS KRIPTOGRAFI, VALIDASI, & LOG AMAN
// ============================================================================

function computeHmacSha256Hex_(message, secret) {
  var bytes = Utilities.computeHmacSha256Signature(
    String(message),
    String(secret),
    Utilities.Charset.UTF_8
  );
  return bytesToHex_(bytes);
}

function computeSha256Hex_(value) {
  var bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(value),
    Utilities.Charset.UTF_8
  );
  return bytesToHex_(bytes);
}

function bytesToHex_(bytes) {
  var out = [];
  for (var i = 0; i < bytes.length; i++) {
    var v = bytes[i];
    if (v < 0) v += 256;
    var h = v.toString(16);
    out.push(h.length === 1 ? '0' + h : h);
  }
  return out.join('');
}

function constantTimeEqual_(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length === 0 || a.length !== b.length) {
    return false;
  }
  var diff = 0;
  for (var i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function isValidEmail_(email) {
  if (typeof email !== 'string') return false;
  var clean = email.trim().toLowerCase();
  if (!clean || clean.length > 254) return false;
  if (/[\r\n]/.test(clean)) return false;
  return EMAIL_REGEX.test(clean);
}

function normalizeSingleLine_(value) {
  return String(value == null ? '' : value)
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

function sanitizeBaseUrl_(url) {
  var raw = normalizeSingleLine_(url).replace(/\/+$/, '');
  if (!raw) return '';
  if (!/^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(raw)) return '';
  return raw;
}

function extractOrigin_(url) {
  var match = /^(https?:\/\/[^/?#]+)/i.exec(String(url || '').trim());
  return match ? match[1].toLowerCase() : '';
}

function parsePositiveInt_(val, fallback, minVal, maxVal) {
  var n = Number(val);
  if (!isFinite(n) || n < minVal) return fallback;
  return Math.min(Math.floor(n), maxVal);
}

function escapeHtml_(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getEffectiveSenderEmail_() {
  try {
    if (typeof Session === 'undefined' || !Session || typeof Session.getEffectiveUser !== 'function') {
      return '';
    }
    var user = Session.getEffectiveUser();
    var email = user && typeof user.getEmail === 'function' ? String(user.getEmail() || '') : '';
    return normalizeSingleLine_(email).toLowerCase();
  } catch (_e) {
    return '';
  }
}

function getRemainingQuotaSafe_() {
  try {
    var q = MailApp.getRemainingDailyQuota();
    return isFinite(Number(q)) ? Number(q) : null;
  } catch (_e) {
    return null;
  }
}

function logSafe_(event, meta) {
  try {
    Logger.log(JSON.stringify({ service: 'warismu-email-gas', event: event, meta: meta || {} }));
  } catch (_e) {
    // Abaikan kegagalan log agar tidak mengganggu pengiriman
  }
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
