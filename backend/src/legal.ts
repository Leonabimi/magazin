// legal.ts — the Privacy Policy and Terms of Service, in Albanian and English,
// served as plain pages at /privacy and /terms (the app stores ask for a public
// address) and accepted once by each workspace's Owner (routes/legal.ts).
//
// Who runs the service comes from the server's settings, so each installation
// names its own company:
//   OPERATOR_NAME     Magazin sh.p.k.
//   OPERATOR_ADDRESS  Rr. Agim Ramadani 15, 10000 Prishtinë
//   OPERATOR_EMAIL    privacy@yourcompany.com   (questions and data requests)
//   OPERATOR_NUI      the company's NUI (optional)
// A text change that people must accept again gets a new LEGAL_VERSION.
// Written against Kosovo Law No. 06/L-082 on Protection of Personal Data; have
// a lawyer read it before the first paying client.

export const LEGAL_VERSION = '2026-10-24'

export interface Operator { name: string; address: string; email: string; nui: string }

export function operator(): Operator {
  return {
    name: process.env.OPERATOR_NAME || '[company name: set OPERATOR_NAME]',
    address: process.env.OPERATOR_ADDRESS || '[address: set OPERATOR_ADDRESS]',
    email: process.env.OPERATOR_EMAIL || '[email: set OPERATOR_EMAIL]',
    nui: process.env.OPERATOR_NUI || '',
  }
}

type Lang = 'sq' | 'en'
interface Section { h: string; p: string[] }
type Doc = Record<Lang, { title: string; intro: string; sections: Section[] }>

const privacy = (o: Operator): Doc => ({
  sq: {
    title: 'Politika e privatësisë',
    intro: `Kjo politikë tregon cilat të dhëna personale përpunon Magazin, pse, ku ruhen dhe si mund t'i kontrolloni. Shërbimin e ofron ${o.name}${o.nui ? ` (NUI ${o.nui})` : ''}, ${o.address} ("ne"). Bazohet në Ligjin Nr. 06/L-082 për Mbrojtjen e të Dhënave Personale.`,
    sections: [
      { h: '1. Kush për çfarë përgjigjet', p: [
        'Distributori që përdor Magazin (kompania e Pronarit të hapësirës së punës) vendos cilat të dhëna fut për dyqanet, punonjësit dhe porositë e veta. Për këto të dhëna, distributori është kontrollues dhe ne jemi përpunues: i përpunojmë vetëm për t\'i ofruar shërbimin, sipas udhëzimeve të tij.',
        'Për llogarinë e Pronarit, faturimin e abonimit dhe raportet teknike të gabimeve, kontrollues jemi ne.',
      ] },
      { h: '2. Çfarë të dhënash', p: [
        'Llogaritë: emri, emaili, telefoni, roli, fjalëkalimi (vetëm si hash Argon2id, kurrë si tekst), koha e hyrjes së fundit.',
        'Të dhënat e biznesit: dyqanet (emri, adresa, NUI, numri TVSH, personi i kontaktit), produktet dhe çmimet, porositë, faturat, notat e kreditit, pagesat, paratë në dorëzim, kthimet, ambalazhet.',
        'Dorëzimi: emri i personit që nënshkroi pranimin dhe shënimet e shoferit.',
        'Teknike: tokeni i njoftimeve në telefon, gjuha e telefonit; kur aplikacioni ose serveri has një gabim: mesazhi i gabimit, ekrani, lloji i pajisjes/shfletuesit dhe cila llogari ishte e hyrë.',
        'Nuk mbledhim vendndodhjen e telefonit, nuk përdorim cookies reklamuese dhe nuk shesim të dhëna.',
      ] },
      { h: '3. Pse', p: [
        'Për të ofruar shërbimin që distributori ka porositur (kontrata): porositë, faturat, dorëzimet, raportet.',
        'Për detyrime ligjore: faturat dhe regjistri fiskal ruhen siç kërkon ligji tatimor dhe i kontabilitetit i Kosovës.',
        'Për interes legjitim: siguria (kufizimi i përpjekjeve të hyrjes, regjistri i aktivitetit), rregullimi i gabimeve.',
      ] },
      { h: '4. Ku ruhen dhe kush i sheh', p: [
        'Të dhënat ruhen në serverin tonë në Bashkimin Evropian (Gjermani), në një bazë të dhënash me kopje rezervë ditore (30 ditë).',
        'Brenda hapësirës së punës, secili sheh vetëm atë që i lejon roli: shoferët dhe magazina nuk shohin çmimet e blerjes ose financat e dyqaneve; çdo dyqan sheh vetëm porositë dhe faturat e veta.',
        'Shërbime të jashtme që marrin pjesë të vogla të dhënash: ofruesi i emailit (për lidhjet e fjalëkalimit dhe ftesat), Google Firebase dhe Apple (vetëm tokeni dhe teksti i njoftimit), OpenStreetMap/Nominatim dhe OSRM (adresat e dyqaneve për hartën dhe rrugën), Google Fonts (shkronjat). Hartat e Google hapen vetëm kur shoferi i zgjedh.',
      ] },
      { h: '5. Sa kohë', p: [
        'Llogaritë dhe të dhënat ruhen sa kohë që hapësira e punës është aktive.',
        'Faturat, notat e kreditit dhe regjistri fiskal ruhen aq sa kërkon ligji tatimor dhe i kontabilitetit, edhe pas mbylljes së një llogarie të vetme.',
        'Raportet e gabimeve fshihen pas 90 ditësh. Kopjet rezervë mbahen 30 ditë.',
        'Kur Pronari kërkon fshirjen e hapësirës së punës, ajo fshihet 30 ditë më vonë me gjithçka në të; deri atëherë Pronari mund t\'i shkarkojë të gjitha të dhënat ose ta anulojë fshirjen. Kopjet rezervë skadojnë brenda 30 ditëve të tjera. Faturat tona të abonimit për kompaninë mbeten në kontabilitetin tonë, siç e kërkon ligji.',
      ] },
      { h: '6. Të drejtat tuaja', p: [
        'Keni të drejtë të kërkoni qasje, korrigjim, fshirje, kufizim të përpunimit, kundërshtim dhe bartje të të dhënave.',
        'Llogarinë e fshini vetë në aplikacion: "Ndrysho fjalëkalimin" → "Fshi llogarinë time". Për të dhënat që i ka futur distributori juaj (p.sh. si dyqan), drejtojuni fillimisht atij; ne e ndihmojmë.',
        `Për çdo pyetje: ${o.email}. Përgjigjemi brenda 30 ditëve.`,
        'Keni të drejtë të ankoheni te Agjencia për Informim dhe Privatësi (AIP) e Kosovës.',
      ] },
      { h: '7. Siguria', p: [
        'Lidhje vetëm me HTTPS, fjalëkalime të ruajtura me Argon2id, dalje nga të gjitha pajisjet pas ndryshimit të fjalëkalimit, kufizim i përpjekjeve të hyrjes, të drejta sipas roleve dhe ndarje e plotë mes kompanive.',
        'Nëse ndodh një shkelje e sigurisë që rrezikon të dhënat tuaja, njoftojmë distributorin dhe AIP-në siç kërkon ligji.',
      ] },
      { h: '8. Ndryshimet', p: [
        'Kur e ndryshojmë këtë politikë në mënyrë të rëndësishme, Pronari e sheh dhe e pranon sërish në aplikacion. Data e versionit është në fund të faqes.',
      ] },
    ],
  },
  en: {
    title: 'Privacy Policy',
    intro: `This policy explains which personal data Magazin processes, why, where it is kept and how you can control it. The service is provided by ${o.name}${o.nui ? ` (NUI ${o.nui})` : ''}, ${o.address} ("we"). It follows Kosovo Law No. 06/L-082 on Protection of Personal Data.`,
    sections: [
      { h: '1. Who is responsible for what', p: [
        'The distributor that uses Magazin (the company of the workspace Owner) decides which data it enters about its shops, staff and orders. For that data the distributor is the controller and we are the processor: we process it only to provide the service, on its instructions.',
        'For the Owner\'s account, subscription billing and technical error reports, we are the controller.',
      ] },
      { h: '2. What data', p: [
        'Logins: name, email, phone, role, password (only as an Argon2id hash, never as text), time of last sign-in.',
        'Business data: shops (name, address, NUI, VAT number, contact person), products and prices, orders, invoices, credit notes, payments, cash at the door, returns, empties.',
        'Delivery: the name of whoever signed for a delivery, and the driver\'s notes.',
        'Technical: the phone\'s notification token and language; when the app or server hits an error: the error message, the screen, the device/browser type and which login was signed in.',
        'We do not collect the phone\'s location, do not use advertising cookies and do not sell data.',
      ] },
      { h: '3. Why', p: [
        'To provide the service the distributor ordered (contract): orders, invoices, deliveries, reports.',
        'For legal obligations: invoices and the fiscal register are kept as Kosovo tax and accounting law requires.',
        'For legitimate interest: security (sign-in attempt limits, the activity log) and fixing errors.',
      ] },
      { h: '4. Where it is kept and who sees it', p: [
        'Data is kept on our server in the European Union (Germany), in one database with daily backups (30 days).',
        'Inside a workspace, each person sees only what their role allows: drivers and the warehouse don\'t see purchase prices or shops\' finances; each shop sees only its own orders and invoices.',
        'Outside services that receive small parts of the data: the email provider (password links and invites), Google Firebase and Apple (only the notification token and text), OpenStreetMap/Nominatim and OSRM (shop addresses, for the map and the route), Google Fonts (the typeface). Google Maps opens only when a driver chooses it.',
      ] },
      { h: '5. How long', p: [
        'Logins and data are kept while the workspace is active.',
        'Invoices, credit notes and the fiscal register are kept as long as tax and accounting law requires, even after one login is closed.',
        'Error reports are deleted after 90 days. Backups are kept for 30 days.',
        'When the Owner asks for the workspace to be deleted, it is deleted 30 days later with everything in it; until then the Owner can download all of its data or cancel. Backups expire within a further 30 days. Our own subscription invoices to the company stay in our accounts, as the law requires.',
      ] },
      { h: '6. Your rights', p: [
        'You may ask for access, correction, deletion, restriction, objection and portability of your data.',
        'You delete your login yourself in the app: "Change password" → "Delete my account". For data your distributor entered (for example as a shop), ask them first; we help them.',
        `Any question: ${o.email}. We answer within 30 days.`,
        'You may complain to Kosovo\'s Information and Privacy Agency (AIP).',
      ] },
      { h: '7. Security', p: [
        'HTTPS only, passwords stored with Argon2id, sign-out on every device after a password change, sign-in attempt limits, rights by role and full separation between companies.',
        'If a security breach puts your data at risk, we inform the distributor and the AIP as the law requires.',
      ] },
      { h: '8. Changes', p: [
        'When we change this policy in a way that matters, the Owner sees it and accepts it again in the app. The version date is at the end of the page.',
      ] },
    ],
  },
})

const terms = (o: Operator): Doc => ({
  sq: {
    title: 'Kushtet e shërbimit',
    intro: `Këto kushte janë marrëveshja mes ${o.name}${o.nui ? ` (NUI ${o.nui})` : ''} ("ne") dhe kompanisë që përdor Magazin ("klienti"). Pronari i hapësirës së punës i pranon në emër të kompanisë.`,
    sections: [
      { h: '1. Shërbimi', p: [
        'Magazin është program për porosi dhe shpërndarje: porositë e dyqaneve, miratimi, faturat, magazina, dorëzimet, pagesat dhe raportet, në ueb, telefon dhe kompjuter.',
        'Faturat tatimore dhe librat e shitjes/blerjes përgatiten sipas rregullave të Kosovës, por klienti mbetet përgjegjës për deklarimet e veta tatimore. Kuponët fiskalë për konsumatorë fundorë kërkojnë certifikim nga ATK; derisa Magazin të certifikohet, ato lëshohen në pajisjen fiskale të certifikuar të klientit.',
      ] },
      { h: '2. Llogaritë', p: [
        'Klienti krijon llogaritë për punonjësit dhe dyqanet e veta dhe përgjigjet për ato që bëjnë me to. Fjalëkalimet mbahen sekret; nëse dyshoni se dikush tjetër e di, ndryshojeni menjëherë.',
        'Ndalohet përpjekja për të hyrë në të dhënat e kompanive të tjera, për të ngarkuar serverin qëllimisht ose për të përdorur shërbimin për diçka të paligjshme.',
      ] },
      { h: '3. Çmimi dhe pagesa', p: [
        'Çmimi mujor dhe periudha falas provuese janë ato që janë rënë dakord me klientin. Çdo muaj lëshojmë faturë me të dhënat bankare; pagesa bëhet me transfer bankar deri në datën e faturës.',
        '7 ditë para afatit Pronari sheh një kujtesë në aplikacion. Nëse fatura mbetet e papaguar 14 ditë pas afatit, hapësira e punës kalon në "vetëm lexim": të dhënat shihen dhe shkarkohen, por nuk bëhen porosi ose ndryshime të reja derisa të regjistrohet pagesa. Të dhënat nuk fshihen për shkak të vonesës.',
      ] },
      { h: '4. Të dhënat e klientit', p: [
        'Të dhënat që fut klienti janë të klientit. Ne i përpunojmë vetëm për të ofruar shërbimin, siç përshkruan Politika e privatësisë, e cila është pjesë e këtyre kushteve.',
        'Klienti mund t\'i eksportojë të dhënat në çdo kohë: të gjitha së bashku në një skedar (Cilësimet e hapësirës → Të dhënat tuaja), ose si CSV, fatura dhe libra.',
      ] },
      { h: '5. Disponueshmëria', p: [
        'Përpiqemi që shërbimi të jetë në punë gjithmonë dhe bëjmë kopje rezervë çdo ditë, por nuk premtojmë që nuk do të ketë kurrë ndërprerje. Mirëmbajtjet e planifikuara i bëjmë kur ka pak punë dhe i lajmërojmë paraprakisht kur mundemi.',
        'Telefoni i shoferit i ruan dorëzimet dhe shitjet nga furgoni kur nuk ka sinjal dhe i dërgon më vonë.',
      ] },
      { h: '6. Përgjegjësia', p: [
        'Përgjegjësia jonë për dëmet e drejtpërdrejta nga përdorimi i shërbimit kufizohet në shumën që klienti ka paguar në 12 muajt e fundit. Nuk përgjigjemi për fitimin e humbur ose dëmet e tërthorta, përveç rasteve kur ligji nuk e lejon këtë kufizim (p.sh. qëllim i keq ose pakujdesi e rëndë).',
      ] },
      { h: '7. Përfundimi', p: [
        'Klienti mund ta ndërpresë shërbimin në çdo kohë; muaji i paguar nuk kthehet. Ne mund ta ndërpresim me 30 ditë njoftim, ose menjëherë nëse këto kushte shkelen rëndë.',
        'Pas përfundimit, klienti ka 30 ditë për të shkarkuar të dhënat; pastaj fshihen, përveç atyre që ligji kërkon t\'i ruajmë.',
      ] },
      { h: '8. Ndryshimet dhe ligji', p: [
        'Kur i ndryshojmë këto kushte, Pronari i sheh dhe i pranon sërish në aplikacion.',
        'Zbatohet ligji i Republikës së Kosovës. Mosmarrëveshjet zgjidhen fillimisht me marrëveshje, e pastaj në gjykatën kompetente në Prishtinë.',
        `Kontakti: ${o.email}.`,
      ] },
    ],
  },
  en: {
    title: 'Terms of Service',
    intro: `These terms are the agreement between ${o.name}${o.nui ? ` (NUI ${o.nui})` : ''} ("we") and the company that uses Magazin ("the client"). The workspace Owner accepts them on the company's behalf.`,
    sections: [
      { h: '1. The service', p: [
        'Magazin is ordering and distribution software: shop orders, approval, invoices, the warehouse, deliveries, payments and reports, on the web, phones and computers.',
        'Tax invoices and the sales/purchase books are prepared to Kosovo\'s rules, but the client stays responsible for its own tax returns. Fiscal receipts for final consumers need ATK certification; until Magazin is certified, they are issued on the client\'s certified fiscal device.',
      ] },
      { h: '2. Accounts', p: [
        'The client creates the logins for its own staff and shops and answers for what is done with them. Passwords are kept secret; if you think someone else knows one, change it at once.',
        'It is not allowed to try to reach other companies\' data, to overload the server on purpose, or to use the service for anything unlawful.',
      ] },
      { h: '3. Price and payment', p: [
        'The monthly price and the free trial are those agreed with the client. Each month we issue an invoice with our bank details; payment is by bank transfer by the invoice\'s due date.',
        '7 days before it is due, the Owner sees a reminder in the app. If an invoice is still unpaid 14 days after it was due, the workspace becomes "read-only": data can be seen and downloaded, but no new orders or changes are made until the payment is recorded. Data is never deleted because a payment is late.',
      ] },
      { h: '4. The client\'s data', p: [
        'The data the client enters belongs to the client. We process it only to provide the service, as the Privacy Policy describes; the Privacy Policy is part of these terms.',
        'The client can export its data at any time: all of it as one file (Workspace settings → Your data), or as CSV, invoices and books.',
      ] },
      { h: '5. Availability', p: [
        'We aim to keep the service running at all times and back it up every day, but we don\'t promise that it will never be interrupted. Planned maintenance is done at quiet times and announced in advance when we can.',
        'The driver\'s phone keeps deliveries and van sales made without signal and sends them later.',
      ] },
      { h: '6. Liability', p: [
        'Our liability for direct damage from using the service is limited to what the client paid in the last 12 months. We are not liable for lost profit or indirect damage, except where the law does not allow that limit (such as intent or gross negligence).',
      ] },
      { h: '7. Ending', p: [
        'The client may stop at any time; a month already paid is not refunded. We may end the service with 30 days\' notice, or at once if these terms are seriously broken.',
        'After the end, the client has 30 days to download its data; then it is deleted, except what the law requires us to keep.',
      ] },
      { h: '8. Changes and law', p: [
        'When we change these terms, the Owner sees them and accepts them again in the app.',
        'The law of the Republic of Kosovo applies. Disputes are first settled by agreement, and then before the competent court in Prishtina.',
        `Contact: ${o.email}.`,
      ] },
    ],
  },
})

export const LEGAL_DOCS = { privacy, terms }
export type LegalDoc = keyof typeof LEGAL_DOCS

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

/** The whole page: Albanian, then English (?lang=en puts English first). */
export function legalPage(kind: LegalDoc, first: Lang = 'sq'): string {
  const doc = LEGAL_DOCS[kind](operator())
  const order: Lang[] = first === 'en' ? ['en', 'sq'] : ['sq', 'en']
  const other = kind === 'privacy' ? 'terms' : 'privacy'
  const part = (l: Lang) => {
    const d = doc[l]
    return `<section lang="${l}" id="${l}">
  <h1>${esc(d.title)}</h1>
  <p class="intro">${esc(d.intro)}</p>
  ${d.sections.map((s) => `<h2>${esc(s.h)}</h2>\n  ${s.p.map((p) => `<p>${esc(p)}</p>`).join('\n  ')}`).join('\n  ')}
  <p class="ver">${l === 'sq' ? 'Versioni' : 'Version'} ${LEGAL_VERSION}</p>
</section>`
  }
  return `<!doctype html>
<html lang="${order[0]}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Magazin · ${esc(doc[order[0]].title)}</title>
<style>
  :root { color-scheme: light dark; --bg: #fafaf9; --ink: #1c1917; --ink2: #57534e; --line: #e7e5e4; --accent: #2563eb; }
  @media (prefers-color-scheme: dark) { :root { --bg: #1c1917; --ink: #f5f5f4; --ink2: #a8a29e; --line: #44403c; --accent: #60a5fa; } }
  body { margin: 0; background: var(--bg); color: var(--ink); font: 16px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 760px; margin: 0 auto; padding: 24px 16px 64px; }
  nav { display: flex; flex-wrap: wrap; gap: 8px 18px; font-size: 14px; padding-bottom: 14px; border-bottom: 1px solid var(--line); }
  nav b { margin-right: auto; }
  a { color: var(--accent); }
  h1 { font-size: 28px; line-height: 1.2; margin: 32px 0 12px; }
  h2 { font-size: 18px; margin: 28px 0 6px; }
  p { margin: 0 0 10px; }
  .intro { color: var(--ink2); }
  .ver { color: var(--ink2); font-size: 13px; margin-top: 24px; }
  section + section { border-top: 1px solid var(--line); margin-top: 40px; }
</style>
</head>
<body><main>
<nav><b>Magazin</b><a href="#sq">Shqip</a><a href="#en">English</a><a href="${other}">${esc(LEGAL_DOCS[other](operator()).sq.title)} · ${esc(LEGAL_DOCS[other](operator()).en.title)}</a></nav>
${order.map(part).join('\n')}
</main></body></html>`
}
