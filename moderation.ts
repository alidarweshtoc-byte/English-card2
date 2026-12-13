const KEY = 'mufradat_blocked_users';

export function getBlocked(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function blockUser(id: string): string[] {
  const next = Array.from(new Set([...getBlocked(), id]));
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

export async function reportContent(sender: string, senderId: string, text: string) {
  if (!window.confirm(`الإبلاغ عن هذه الرسالة من ${sender}؟`)) return;
  try {
    const res = await fetch('/api/report-issue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({
        category: 'بلاغ عن محتوى',
        message: `المرسل: ${sender} (${senderId})\nالمحتوى: ${text || 'رسالة صوتية'}`,
      }),
    });
    window.alert(res.ok ? 'تم إرسال البلاغ.' : 'تعذر إرسال البلاغ، حاول لاحقاً.');
  } catch {
    window.alert('تعذر إرسال البلاغ، تأكد من الإنترنت.');
  }
}
