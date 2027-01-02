/**
 * Riwaq contact-mail bridge — optional, free Gmail notification.
 * Deploy as a Web App that executes as your account.
 * Store RIWAQ_MAIL_TOKEN and RIWAQ_CONTACT_TO in Script Properties.
 */
function doGet() {
  return json_({ ok: true, service: 'riwaq-contact-mail' });
}

function doPost(e) {
  try {
    const properties = PropertiesService.getScriptProperties();
    const expectedToken = properties.getProperty('RIWAQ_MAIL_TOKEN') || '';
    const destination = properties.getProperty('RIWAQ_CONTACT_TO') || '';
    const data = JSON.parse((e && e.postData && e.postData.contents) || '{}');

    if (!expectedToken || !destination || !data.token || data.token !== expectedToken) {
      return json_({ ok: false, error: 'unauthorized' });
    }

    const name = String(data.name || '').trim().slice(0, 80);
    const email = String(data.email || '').trim().slice(0, 254);
    const category = String(data.category || 'استفسار').trim().slice(0, 40);
    const subject = String(data.subject || 'رسالة من رواق').trim().slice(0, 120);
    const message = String(data.message || '').trim().slice(0, 5000);
    if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        subject.length < 3 || message.length < 10) {
      return json_({ ok: false, error: 'invalid_fields' });
    }

    const remaining = MailApp.getRemainingDailyQuota();
    if (remaining < 1) return json_({ ok: false, error: 'daily_mail_quota_exhausted' });

    const body = [
      'وصلت رسالة جديدة من مركز مساعدة رِواق.',
      '',
      'الاسم: ' + name,
      'البريد: ' + email,
      'النوع: ' + category,
      'العنوان: ' + subject,
      '',
      'نص الرسالة:',
      message,
    ].join('\n');

    MailApp.sendEmail({
      to: destination,
      subject: '[رِواق] ' + subject,
      body: body,
      replyTo: email,
      name: 'مركز مساعدة رِواق',
    });
    return json_({ ok: true });
  } catch (error) {
    return json_({ ok: false, error: String(error && error.message || error) });
  }
}

function authorizeMail() {
  // Run this once from the Apps Script editor to grant the mail permission.
  return MailApp.getRemainingDailyQuota();
}

function json_(value) {
  return ContentService
    .createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}
