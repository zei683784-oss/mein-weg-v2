import './styles/main.css';

function renderBootShell(root: HTMLElement): void {
  const card = document.createElement('main');
  card.className = 'boot-card';

  const header = document.createElement('div');
  header.className = 'boot-header';

  const title = document.createElement('h1');
  title.className = 'boot-title';
  const titleBdi = document.createElement('bdi');
  titleBdi.textContent = 'Mein Weg: Ausbildung V2';
  title.appendChild(titleBdi);

  const badge = document.createElement('span');
  badge.className = 'boot-badge';
  const badgeBdi = document.createElement('bdi');
  badgeBdi.textContent = 'Step 0.1';
  badge.appendChild(badgeBdi);

  header.append(title, badge);

  const desc = document.createElement('p');
  desc.className = 'boot-desc';
  desc.innerHTML =
    'تم إعداد البنية التحتية والنشر التلقائي بنجاح. هذا التحقق يؤكد عمل الاتجاه العربي (<bdi>RTL</bdi>)، عزل المصطلحات اللاتينية (<bdi>bdi</bdi>)، وحواف الأمان (<bdi>safe-area-inset</bdi>) على الهاتف.';

  const chips = document.createElement('div');
  chips.className = 'boot-chips';

  const items: { label: string; accent?: boolean }[] = [
    { label: '280 €', accent: true },
    { label: 'WG' },
    { label: 'DHL' },
    { label: 'SCHUFA' },
    { label: 'Probezeit' },
    { label: 'Tagesbericht' },
  ];

  for (const item of items) {
    const chip = document.createElement('span');
    chip.className = item.accent ? 'chip chip-accent' : 'chip';
    const bdi = document.createElement('bdi');
    bdi.textContent = item.label;
    chip.appendChild(bdi);
    chips.appendChild(chip);
  }

  const nextNote = document.createElement('p');
  nextNote.className = 'boot-desc';
  nextNote.innerHTML =
    'الخطوة التالية بعد تأكيدك: <bdi>Step 0.2</bdi> — محرك <bdi>WebGLRenderer</bdi> الواحد، حلقة <bdi>GameLoop</bdi>، ومشهد الاختبار مع لوحة الأداء.';

  card.append(header, desc, chips, nextNote);
  root.replaceChildren(card);
}

const appRoot = document.getElementById('app');
if (!appRoot) {
  throw new Error('Missing #app mount element');
}

renderBootShell(appRoot);
