// Privacy notice and terms, in Vietnamese and English, in a friendly voice (Hoang, 23 Dec 2026: reassure, do not threaten).
// Nothing here is sent anywhere: the answer is kept in this browser.
// Change VERSION when the meaning of the terms changes, so everyone is shown them once more.
import { h, open, close, seg } from './ui.js';
import { recall, keep } from './store.js';

const VERSION = '2026-12';
const MAIL = 'lkhoangedu@gmail.com';
const viFirst = () => (navigator.language || '').toLowerCase().startsWith('vi');
const privacyPage = text => h('a', { href: '../privacy/', target: '_blank', rel: 'noopener' }, text);
// In the texts below, **words** are bold and ==words== get the yellow highlighter.
const rich = x => (Array.isArray(x) ? x.map(rich) : typeof x !== 'string' ? x
  : x.split(/(\*\*.+?\*\*|==.+?==)/).filter(Boolean).map(p => (p.startsWith('**') ? h('b', {}, p.slice(2, -2)) : p.startsWith('==') ? h('mark', {}, p.slice(2, -2)) : p)));

const mail = () => h('a', { href: 'mailto:' + MAIL }, MAIL);
const TEXT = {
  vi: { title: 'Quyền riêng tư và điều khoản sử dụng', close: 'Đóng', parts: [
    ['Trang này không thu thập dữ liệu cá nhân', [
      'Trang scanner này ==không thu thập bất kỳ dữ liệu cá nhân nào== của bạn: **không tên, không email, không tài khoản**, và không một nội dung nào từ ảnh hay bản scan.',
      'Ảnh, bản scan, chữ đọc được từ ảnh và chữ ký đã lưu đều được xử lý và lưu **ngay trong trình duyệt, trên thiết bị của bạn**. Chúng **không được tải lên** và không được gửi cho mình (Hoàng Lê) hay bất kỳ ai.',
      ['Trang chỉ **đếm lượt truy cập một cách ẩn danh**, để mình biết công cụ có hữu ích hay không: tên trang, thời gian mở trang và một mã ngẫu nhiên do trình duyệt tạo ra. Những con số này **không cho biết bạn là ai**. Như mọi trang web, máy chủ (Cloudflare) cần thấy địa chỉ IP của bạn để gửi trang về máy; mình không lưu lại. Chi tiết có ở ', privacyPage('trang quyền riêng tư'), '.'],
      'Bản scan nằm trong trình duyệt **cho đến khi bạn xóa**. Khi bạn lưu hoặc chia sẻ một tệp, tệp sẽ đến **đúng nơi bạn chọn**.']],
    ['Vài lời nhắc nhỏ khi scan giấy tờ', [
      'Ảnh thẻ căn cước (CCCD, CMND) được pháp luật Việt Nam xếp vào **dữ liệu cá nhân nhạy cảm** (Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15, Nghị định số 356/2025/NĐ-CP), nên rất đáng được **giữ gìn cẩn thận**. Hộ chiếu, giấy phép lái xe và các giấy tờ có thông tin cá nhân cũng vậy.',
      'Tốt nhất là scan **giấy tờ của chính bạn**. Nếu là giấy tờ của người khác, bạn hãy **hỏi ý họ trước** và chỉ dùng bản scan cho đúng việc đã thống nhất nhé.',
      'Trên **máy dùng chung**, bạn nhớ xuất tệp cần giữ rồi **xóa bản scan** trước khi rời đi.',
      'Khi không còn cần nữa, bạn có thể **xóa bản scan và tệp đã xuất** cho yên tâm.']],
    ['Đôi điều về trách nhiệm', [
      'Đây là **công cụ miễn phí** mình làm để hỗ trợ giáo viên và học viên. Công cụ được cung cấp **nguyên trạng**, nên mình không thể cam kết nó luôn chính xác hay luôn hoạt động. Bạn nhớ **xem lại từng bản scan** trước khi dùng nhé. Bản scan không thay thế bản gốc hay bản sao có chứng thực.',
      'Vì mọi thứ nằm trên thiết bị của bạn, mình **không nhận, không lưu và không xem được** giấy tờ hay dữ liệu bạn scan, và cũng không thể khôi phục giúp nếu chúng bị xóa.',
      '**Bạn là người quyết định** scan gì, lưu ở đâu và chia sẻ với ai. Vì vậy, việc dùng bản scan **đúng pháp luật** và có **sự đồng ý của những người liên quan** là phần của bạn.',
      'Trong phạm vi pháp luật cho phép, mình **không chịu trách nhiệm** về mất mát, thiệt hại hay tranh chấp phát sinh từ việc dùng công cụ, ví dụ khi bản scan bị mất do xóa dữ liệu trình duyệt.',
      'Nội dung này **không phải là tư vấn pháp lý**. Khi dùng công cụ, **bạn đồng ý với các điều khoản này**. Có gì chưa rõ, bạn cứ viết cho mình nhé.']]],
    foot: ['Liên hệ: ', mail(), '. Cập nhật ngày 23 tháng 12 năm 2026.'] },
  en: { title: 'Privacy and terms', close: 'Close', parts: [
    ['This page collects no personal data', [
      'This scanner page ==does not collect any personal data== about you: **no names, no emails, no accounts**, and nothing from your pictures or scans.',
      'Pictures, scans, the text read from them and saved signatures are processed and kept **in your browser, on your device**. They are **not uploaded** and are never sent to me (Hoàng Lê) or anyone else.',
      ['The page only **counts visits anonymously**, so I can see whether the tool is useful: the page name, the time on the page and a random code made by your browser. These numbers **do not say who you are**. Like every website, the host (Cloudflare) has to see your IP address to deliver the page; I do not keep it. Details are on the ', privacyPage('privacy page'), '.'],
      'Scans stay in your browser **until you delete them**. When you save or share a file, it goes **exactly where you choose**.']],
    ['A few friendly reminders', [
      'Under Vietnamese law a picture of an identity card (căn cước, CCCD, CMND) counts as **sensitive personal data** (Law on Personal Data Protection 91/2025/QH15, Decree 356/2025/NĐ-CP), so it is well worth **looking after**. The same goes for passports, driving licences and other papers with personal details.',
      'It is best to scan **your own papers**. If they belong to someone else, please **ask them first** and use the scan only for what you agreed.',
      'On a **shared computer**, remember to export what you need and **delete your scans** before you leave.',
      'When you no longer need a scan or an exported file, you can **delete it** for peace of mind.']],
    ['A word about responsibility', [
      'This is a **free tool** I made to help teachers and students. It is provided **as it is**, so I cannot promise that it is always accurate or always available. Please **look over each scan** before you use it. A scan does not replace the original or a certified copy.',
      'Because everything stays on your device, I **do not receive, store or see** the papers and data you scan, and I cannot recover them if they are deleted.',
      '**You choose** what to scan, where to keep it and who to share it with. So using your scans **lawfully**, and with **the consent of the people concerned**, is your part.',
      'As far as the law allows, I am **not liable** for loss, damage or disputes that come from using the tool, for example scans lost when browser data is cleared.',
      'This is **not legal advice**. By using the scanner **you agree to these terms**. If anything is unclear, just write to me.']]],
    foot: ['Questions: ', mail(), '. Updated 23 December 2026.'] },
};

/* the full text, with a language switch */
export function terms() {
  let lang = viFirst() ? 'vi' : 'en';
  const body = h('div', { class: 'terms', tabIndex: 0 }), shut = h('button', { class: 'main', onclick: () => close() });
  const draw = () => {
    const t = TEXT[lang];
    body.lang = lang; shut.textContent = t.close;
    body.replaceChildren(h('h2', {}, t.title), ...t.parts.flatMap(([head, items]) => [h('h3', {}, head), h('ul', {}, items.map(x => h('li', {}, rich(x))))]), h('p', { class: 'note' }, t.foot));
    body.scrollTop = 0;
  };
  draw();
  open(h('div', { class: 'sheet' }, seg('Ngôn ngữ · Language', [['vi', 'Tiếng Việt'], ['en', 'English']], lang, v => { lang = v; draw(); }), body,
    h('div', { class: 'row end' }, shut)), { sheet: true });
}

/* the short version, shown once before the first scan. Resolves true when the person has agreed. */
const SHORT = [
  ['vi', 'Trước khi bắt đầu', [
    '==Trang này không thu thập bất kỳ dữ liệu cá nhân nào.== Ảnh và bản scan **chỉ nằm trên thiết bị của bạn**.',
    'Căn cước (CCCD) và giấy tờ tùy thân là **thông tin riêng tư**. Bạn nhớ chỉ scan **giấy tờ của chính bạn**, hoặc của người khác **khi họ đã đồng ý** nhé.',
    'Dùng máy chung thì nhớ **xóa bản scan khi xong**. Lưu gì và chia sẻ với ai là **do bạn quyết định**.']],
  ['en', 'Before you start', [
    '==This page does not collect any personal data.== Your pictures and scans **stay on your device**.',
    'ID cards (CCCD) and identity papers are **private**. Please scan only **your own**, or someone else’s **when they have agreed**.',
    'On a shared computer, remember to **delete your scans when you finish**. What you keep and share is **up to you**.']],
];
export const agreed = () => recall('scan-terms') === VERSION;
export function consent() {
  if (agreed()) return Promise.resolve(true);
  return new Promise(ok => {
    let yes = false;
    const order = viFirst() ? SHORT : [...SHORT].reverse();
    open(h('div', { class: 'sheet terms first' },
      order.map(([lang, title, items]) => h('section', { lang }, h('h2', {}, title), h('ul', {}, items.map(x => h('li', {}, rich(x)))))),
      h('p', { class: 'note' }, 'Khi tiếp tục, bạn đồng ý với điều khoản sử dụng. By continuing you agree to the terms. ',
        h('button', { class: 'link', type: 'button', onclick: terms }, 'Đọc đầy đủ · Read them in full')),
      h('div', { class: 'row end' }, h('button', { onclick: () => close() }, 'Để sau · Later'),
        h('button', { class: 'main', autofocus: true, onclick: () => { yes = true; keep('scan-terms', VERSION); close(); } }, 'Đồng ý · I agree'))),
    { sheet: true, onclose: () => ok(yes) });
  });
}
