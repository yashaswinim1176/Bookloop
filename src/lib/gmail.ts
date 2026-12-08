export interface ReadingSummaryPayload {
  user: {
    id: string;
    name: string;
    email: string;
    college: string;
    university: string;
    branch: string;
    semester: number;
  };
  stats: {
    booksAddedCount: number;
    booksReadCount: number;
    activeBorrowsCount: number;
    pendingRequestsCount: number;
    treesSaved: number;
    studyHours: number;
  };
  booksAdded: {
    id: string;
    title: string;
    author: string;
    passportCode: string;
    dropSpot: string;
    status: string;
  }[];
  booksRead: {
    id: string;
    title: string;
    author: string;
    completedAt: string;
    location: string;
  }[];
  generatedAt: string;
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildReadingSummaryEmail(summary: ReadingSummaryPayload, recipientEmail: string) {
  const dateStr = new Date(summary.generatedAt).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const subject = `BookLoop Live Reading Summary — ${summary.stats.booksReadCount} Read, ${summary.stats.booksAddedCount} Added`;

  const addedLines =
    summary.booksAdded.length > 0
      ? summary.booksAdded
          .map(
            (b, idx) =>
              `${idx + 1}. ${b.title} by ${b.author} (${b.passportCode} • ${b.dropSpot} • ${b.status})`
          )
          .join('\n')
      : 'No books listed on your shelf yet.';

  const readLines =
    summary.booksRead.length > 0
      ? summary.booksRead
          .map(
            (b, idx) =>
              `${idx + 1}. ${b.title} by ${b.author} (${b.completedAt}${b.location ? ` • ${b.location}` : ''})`
          )
          .join('\n')
      : 'Mark any book as read in BookLoop to record your reading milestones here.';

  const textBody = [
    `BookLoop — Real-Time Reading Summary`,
    `Reader: ${summary.user.name} (${summary.user.branch} Sem ${summary.user.semester}, ${summary.user.college})`,
    `Snapshot captured: ${dateStr}`,
    ``,
    `LIVE STATS`,
    `- Books Read: ${summary.stats.booksReadCount}`,
    `- Books Added to BookLoop: ${summary.stats.booksAddedCount}`,
    `- Active Borrows / Holds: ${summary.stats.activeBorrowsCount}`,
    `- Pending Requests: ${summary.stats.pendingRequestsCount}`,
    `- Trees Saved: ${summary.stats.treesSaved}`,
    `- Study Hours Logged: ${summary.stats.studyHours}h`,
    ``,
    `BOOKS YOU HAVE READ (${summary.booksRead.length} tracked entries)`,
    readLines,
    ``,
    `BOOKS YOU HAVE ADDED (${summary.booksAdded.length})`,
    addedLines,
    ``,
    `Read. Share. Repeat. — BookLoop Digital Public Library`,
  ].join('\n');

  const addedHtmlRows =
    summary.booksAdded.length > 0
      ? summary.booksAdded
          .map(
            (b) =>
              `<li style="margin:6px 0;"><strong>${escapeHtml(b.title)}</strong> by ${escapeHtml(
                b.author
              )} <span style="color:#5c685e;font-size:12px;">(${escapeHtml(
                b.passportCode
              )} • ${escapeHtml(b.dropSpot)})</span></li>`
          )
          .join('')
      : '<li style="color:#5c685e;">No books added yet — scan or add a book to share with neighbors!</li>';

  const readHtmlRows =
    summary.booksRead.length > 0
      ? summary.booksRead
          .map(
            (b) =>
              `<li style="margin:6px 0;"><strong>${escapeHtml(b.title)}</strong> by ${escapeHtml(
                b.author
              )} <span style="color:#1E5631;font-size:12px;">(${escapeHtml(b.completedAt)})</span></li>`
          )
          .join('')
      : '<li style="color:#5c685e;">No completed reads logged yet.</li>';

  const htmlBody = `
  <div style="font-family:'Plus Jakarta Sans',Arial,sans-serif;background:#FAF8F4;padding:24px;color:#1A1D1A;">
    <div style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #E2DDD3;border-radius:16px;overflow:hidden;">
      <div style="background:#1E5631;color:#FFFFFF;padding:20px 24px;">
        <div style="font-size:12px;letter-spacing:1px;text-transform:uppercase;opacity:0.85;">BookLoop • Read. Share. Repeat.</div>
        <h1 style="margin:6px 0 0;font-size:22px;font-weight:700;">Your Real-Time Reading Summary</h1>
        <div style="font-size:13px;opacity:0.9;margin-top:4px;">${escapeHtml(summary.user.name)} • Captured ${escapeHtml(dateStr)}</div>
      </div>
      <div style="padding:24px;">
        <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;border-spacing:8px 0;margin:0 -8px 20px;">
          <tr>
            <td style="background:#FAF8F4;border:1px solid #E2DDD3;border-radius:12px;padding:14px;text-align:center;">
              <div style="font-size:26px;font-weight:700;color:#C86D51;">${summary.stats.booksReadCount}</div>
              <div style="font-size:12px;color:#5c685e;">Books Read</div>
            </td>
            <td style="background:#FAF8F4;border:1px solid #E2DDD3;border-radius:12px;padding:14px;text-align:center;">
              <div style="font-size:26px;font-weight:700;color:#1E5631;">${summary.stats.booksAddedCount}</div>
              <div style="font-size:12px;color:#5c685e;">Books Added</div>
            </td>
            <td style="background:#FAF8F4;border:1px solid #E2DDD3;border-radius:12px;padding:14px;text-align:center;">
              <div style="font-size:26px;font-weight:700;color:#1E5631;">${summary.stats.treesSaved}</div>
              <div style="font-size:12px;color:#5c685e;">Trees Saved</div>
            </td>
            <td style="background:#FAF8F4;border:1px solid #E2DDD3;border-radius:12px;padding:14px;text-align:center;">
              <div style="font-size:26px;font-weight:700;color:#1A1D1A;">${summary.stats.studyHours}h</div>
              <div style="font-size:12px;color:#5c685e;">Study Hours</div>
            </td>
          </tr>
        </table>

        <h2 style="font-size:15px;color:#1E5631;margin:0 0 8px;border-bottom:1px solid #EAE5DC;padding-bottom:6px;">Books You Have Read</h2>
        <ul style="padding-left:18px;margin:0 0 18px;font-size:14px;line-height:1.5;">
          ${readHtmlRows}
        </ul>

        <h2 style="font-size:15px;color:#1E5631;margin:0 0 8px;border-bottom:1px solid #EAE5DC;padding-bottom:6px;">Books You Have Added (${summary.booksAdded.length})</h2>
        <ul style="padding-left:18px;margin:0 0 18px;font-size:14px;line-height:1.5;">
          ${addedHtmlRows}
        </ul>

        <p style="font-size:12px;color:#5c685e;margin:18px 0 0;border-top:1px solid #EAE5DC;padding-top:12px;">
          Sent live from your BookLoop account (${escapeHtml(recipientEmail)}). Active borrows: ${summary.stats.activeBorrowsCount} • Pending requests: ${summary.stats.pendingRequestsCount}.
        </p>
      </div>
    </div>
  </div>`;

  return { subject, textBody, htmlBody };
}

export async function sendReadingSummaryViaGmail(params: {
  accessToken: string;
  toEmail: string;
  summary: ReadingSummaryPayload;
}): Promise<{ id: string; threadId?: string }> {
  const { accessToken, toEmail, summary } = params;
  const { subject, textBody, htmlBody } = buildReadingSummaryEmail(summary, toEmail);
  const boundary = `bookloop_boundary_${Date.now()}`;

  const mimeMessage = [
    `To: ${toEmail}`,
    `Subject: =?UTF-8?B?${btoa(unescape(encodeURIComponent(subject)))}?=`,
    `MIME-Version: 1.0`,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    ``,
    `--${boundary}`,
    `Content-Type: text/plain; charset="UTF-8"`,
    `Content-Transfer-Encoding: 8bit`,
    ``,
    textBody,
    ``,
    `--${boundary}`,
    `Content-Type: text/html; charset="UTF-8"`,
    `Content-Transfer-Encoding: 8bit`,
    ``,
    htmlBody,
    ``,
    `--${boundary}--`,
  ].join('\r\n');

  const raw = toBase64Url(mimeMessage);

  const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });

  if (!response.ok) {
    const errBody = await response.json().catch(() => ({}));
    const msg =
      errBody?.error?.message ||
      (response.status === 401 || response.status === 403
        ? 'Gmail send permission expired or was not granted. Please reconnect with Google.'
        : `Gmail send failed (${response.status}).`);
    const err: any = new Error(msg);
    err.status = response.status;
    throw err;
  }

  return response.json();
}
