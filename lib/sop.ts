// Everything the SOP document defines as a fixed list lives here.

export const STATUSES = ['New', 'Attempting contact', 'Connected', 'No response', 'Demo scheduled', 'Demo done', 'Qualified', 'Closed', 'Nurture', 'Lost', 'Invalid'] as const;
// Order used to detect a backwards move (which needs a note).
export const PIPELINE = ['New', 'Attempting contact', 'No response', 'Connected', 'Demo scheduled', 'Demo done', 'Qualified', 'Closed'];
export const LOST_REASONS = ['no budget', 'no need', 'chose a competitor', 'bad timing', 'unreachable', 'other'];
export const QUALITY = ['good fit', 'poor fit', 'junk'];
// SOP 1, step 5: up to three personal call attempts over five working days, then Lost ("unreachable") or Nurture with a date.
export const PERSONAL_ATTEMPTS = 3;
export const PERSONAL_OUTCOMES = ['no answer', 'busy', 'wrong number', 'reached'];
// Three user types (2026-11-17): admin, team (the old bd, approver, delivery, growth, finance and support together) and dev.
// The groups below stay as names for "who may do X", so a role can be split out again later by changing members, not call sites.
export const ROLES = ['admin', 'team', 'dev'];
export const ROLE_INFO: Record<string, string> = {
  admin: 'Everything, including users, settings and the audit log.',
  team: 'All day-to-day work: leads and imports, statuses and demos, templates, onboarding, quotations (including approval), QA, vetting, delivery, invoices and payments, support tickets. Not users or settings.',
  dev: 'Sees only the projects assigned to them, with everything the client provided; sets the build status. No sales data or prices.',
};
// Old role names, kept only so the migration in lib/db.ts can map them to team. They grant nothing.
export const FORMER_TEAM_ROLES = ['bd', 'approver', 'delivery', 'growth', 'finance', 'support'];
// ponytail: the partner portal (app/(app)/partner, partnerLead) is parked, not deleted. Add 'partner' to ROLES to bring it back;
// until then a partner account cannot sign in (lib/auth.ts only accepts ROLES).
export const STAFF_ROLES = ROLES; // everyone inside the company
// Who may do what. Enforced inside the server actions (app/actions.ts), not only hidden in the UI.
// ponytail: role lists, not a permissions table. Move to the DB if roles need editing without a deploy.
const OFFICE = ['admin', 'team'];
export const APPROVER_ROLES = OFFICE; // approve a quotation, vet a build (never the build's own developer)
export const SALES_ROLES = OFFICE; // lead statuses, demos, templates
export const INTAKE_ROLES = OFFICE; // add, import, export and edit leads
export const ONBOARDING_ROLES = OFFICE; // SOP 2 steps
export const ASSIGN_ROLES = OFFICE; // reassign the developer
export const DEV_ROLES = [...OFFICE, 'dev']; // development-stage steps (hand the build to QA)
export const FINANCE_ROLES = OFFICE; // invoices, payments, commission paid flags
export const CLIENT_VIEW_ROLES = OFFICE; // the onboarding list and client pages
export const SUPPORT_ROLES = OFFICE; // support tickets
export const PROJECT_VIEW_ROLES = DEV_ROLES; // the build view
export const ADMIN_ROLES = ['admin']; // users, settings, audit log

export const PRIORITIES = ['Urgent', 'High', 'Normal', 'Low'];
export const TICKET_STATUSES = ['Open', 'In progress', 'Waiting on client', 'Resolved', 'Closed'];
export const TICKET_KINDS = ['in scope', 'new requirement'];
/** What a partner sees instead of the internal status. */
export const PARTNER_STAGE: Record<string, string> = {
  New: 'Received', 'Attempting contact': 'Received', Connected: 'In conversation', 'No response': 'In conversation', Nurture: 'In conversation',
  'Demo scheduled': 'Demo', 'Demo done': 'Demo', Qualified: 'Demo', Closed: 'Won', Lost: 'Not proceeding', Invalid: 'Not proceeding',
};

export const STATUS_TEMPLATE: Record<string, string> = {
  New: 'L1', 'No response': 'L2', Connected: 'L3', 'Demo scheduled': 'L4', 'Demo done': 'L6', Qualified: 'L7', Closed: 'L8', Lost: 'L10',
};

export const SEGMENTS: Record<string, string[]> = {
  'Reception and support': ['Reception and front desk', 'Company enquiry number', 'Helpline number', 'Customer support', 'Technical support', 'Order status', 'Complaints and grievances', 'Warranty and services', 'Returns and exchange', 'After hours and holidays'],
  Reminders: ['Appointment reminders', 'Event reminders', 'RSVP calls', 'Car service reminders', 'Payment and EMI reminders', 'Fee and rent reminders', 'Renewals and policy due', 'Delivery and COD confirmation'],
  Sell: ['Lead callbacks', 'Lead qualification', 'Quote follow-ups', 'Cart recovery', 'Upsell and cross-sell', 'Win-back calls', 'Post-sale check-in', 'Feedback and surveys'],
  'Recruitment and hiring': ['Candidate screening', 'Interview screening', 'Interview reminders', 'Offer follow-ups', 'Joining reminders', 'Document collection', 'Bulk calling and screening'],
  'Bookings and scheduling': ['Appointment booking', 'Rescheduling and cancellations', 'Table and room reservations', 'Site visit and test drive booking', 'Demo booking', 'Waitlist calls'],
  'Collections and payments': ['Overdue payment follow-up', 'Payment link calls', 'Invoice reminders', 'Loan collections', 'Subscription renewal calls', 'Failed payment recovery'],
  'Verification and onboarding': ['KYC and identity verification', 'Address verification', 'Welcome and onboarding calls', 'Account activation', 'Consent confirmation'],
  'Surveys and research': ['CSAT and NPS calls', 'Market research', 'Event feedback', 'Exit interviews'],
  'Notifications and alerts': ['Service outage alerts', 'Schedule change notices', 'Shipment updates', 'Emergency notices'],
  Other: ['Other'],
};
// Use-case names are checkbox values and React keys: they must be unique across segments (lib/sop.test.ts checks).
export const ALL_USE_CASES = Object.values(SEGMENTS).flat();
// From the company website. Optional on a lead.
export const INDUSTRIES = ['Healthcare', 'E-commerce', 'Real estate', 'Fintech', 'Travel', 'Education', 'Hospitality', 'Logistics', 'Insurance', 'Automotive', 'Legal', 'Telecom', 'SaaS', 'Utilities', 'Recruiting', 'Other'];

// Use cases any business tends to need, whatever its industry.
export const GENERIC_USE_CASES = ['Reception and front desk', 'Company enquiry number', 'Helpline number', 'Customer support', 'Complaints and grievances', 'After hours and holidays', 'Lead callbacks', 'Lead qualification', 'Appointment booking', 'Appointment reminders', 'Overdue payment follow-up', 'Feedback and surveys'];
// The use cases a client in each industry most often asks for. Names must exist in SEGMENTS (lib/sop.test.ts checks).
// ponytail: a hand-kept map from our own judgement; revise it from what clients actually tick.
export const INDUSTRY_USE_CASES: Record<string, string[]> = {
  Healthcare: ['Appointment reminders', 'Appointment booking', 'Rescheduling and cancellations', 'Waitlist calls', 'Invoice reminders', 'Welcome and onboarding calls', 'CSAT and NPS calls'],
  'E-commerce': ['Order status', 'Returns and exchange', 'Cart recovery', 'Delivery and COD confirmation', 'Shipment updates', 'Failed payment recovery', 'Upsell and cross-sell', 'Win-back calls'],
  'Real estate': ['Site visit and test drive booking', 'Lead qualification', 'Quote follow-ups', 'Fee and rent reminders', 'Document collection', 'Post-sale check-in'],
  Fintech: ['KYC and identity verification', 'Address verification', 'Account activation', 'Consent confirmation', 'Payment and EMI reminders', 'Loan collections', 'Payment link calls', 'Failed payment recovery'],
  Travel: ['Table and room reservations', 'Rescheduling and cancellations', 'Schedule change notices', 'Quote follow-ups', 'Upsell and cross-sell', 'CSAT and NPS calls'],
  Education: ['Fee and rent reminders', 'Demo booking', 'Event reminders', 'Welcome and onboarding calls', 'Document collection', 'Lead qualification'],
  Hospitality: ['Table and room reservations', 'Rescheduling and cancellations', 'Waitlist calls', 'RSVP calls', 'Event reminders', 'CSAT and NPS calls'],
  Logistics: ['Shipment updates', 'Delivery and COD confirmation', 'Order status', 'Address verification', 'Schedule change notices'],
  Insurance: ['Renewals and policy due', 'KYC and identity verification', 'Quote follow-ups', 'Payment and EMI reminders', 'Document collection', 'Win-back calls'],
  Automotive: ['Car service reminders', 'Site visit and test drive booking', 'Warranty and services', 'Quote follow-ups', 'Renewals and policy due', 'Post-sale check-in'],
  Legal: ['Appointment booking', 'Rescheduling and cancellations', 'Document collection', 'Invoice reminders', 'Consent confirmation'],
  Telecom: ['Technical support', 'Service outage alerts', 'Subscription renewal calls', 'KYC and identity verification', 'Upsell and cross-sell', 'Win-back calls'],
  SaaS: ['Demo booking', 'Technical support', 'Welcome and onboarding calls', 'Subscription renewal calls', 'Failed payment recovery', 'CSAT and NPS calls', 'Win-back calls'],
  Utilities: ['Service outage alerts', 'Emergency notices', 'Schedule change notices', 'Payment link calls', 'Address verification'],
  Recruiting: SEGMENTS['Recruitment and hiring'],
};
/** The use-case picker split three ways: for the client's industry, common to any business, and everything else by segment. Every use case appears exactly once. */
export function useCaseGroups(industry?: string | null) {
  const mine = INDUSTRY_USE_CASES[industry ?? ''] ?? [];
  const generic = GENERIC_USE_CASES.filter((u) => !mine.includes(u));
  const main: Record<string, string[]> = { ...(mine.length ? { [`Most relevant for ${industry}`]: mine } : {}), 'Common to any business': generic };
  const shown = new Set([...mine, ...generic]);
  const more = Object.fromEntries(Object.entries(SEGMENTS).map(([g, u]) => [g, u.filter((x) => !shown.has(x))] as const).filter(([, u]) => u.length));
  return { main, more };
}

// Project status: a finer status inside stages 6 to 10 (it never replaces a stage or its gate).
// Developer sets: In development, Blocked (stage 6) and Deploying, Live (stage 9). The rest follows from QA, vetting and delivery.
export const PROJECT_STATUSES = ['Not started', 'In development', 'Blocked', 'Fixing', 'In QA', 'In vetting', 'Approved for delivery', 'Deploying', 'Live', 'Delivered'];
const STAGE_DEFAULT: Record<number, string> = { 6: 'Not started', 7: 'In QA', 8: 'In vetting', 9: 'Approved for delivery', 10: 'Delivered' };
/** The project status to show; clients created before project statuses existed fall back to their stage. */
export const projectStatus = (c: Record<string, any>) => (c.stage >= 6 ? c.project_status || STAGE_DEFAULT[c.stage] : '');
// Which developer-set status may follow which, by stage. Ready for QA is the existing hand-to-QA step (toQa).
export const DEV_MOVES: Record<string, { stage: number; from: string[] }> = {
  'In development': { stage: 6, from: ['Not started', 'Blocked', 'Fixing'] },
  Blocked: { stage: 6, from: ['Not started', 'In development', 'Fixing'] },
  Deploying: { stage: 9, from: ['Approved for delivery'] },
  Live: { stage: 9, from: ['Deploying'] },
};

// Quotation pickers. Starting lists, not policy: anything else can be typed in the "or type your own" box beside each.
export const TIMELINES = ['1 week from signed contract', '2 weeks from signed contract', '3 weeks from signed contract', '4 weeks from signed contract', '6 weeks from signed contract', '8 weeks from signed contract'];
export const PAYMENT_TERMS = ['100% advance', '50% advance, 50% on delivery', '40% advance, 30% at QA, 30% on delivery', '30% advance, 70% on delivery', '100% on delivery', 'Net 15 days from invoice', 'Net 30 days from invoice', 'Monthly, billed in advance', 'Monthly, billed in arrears'];

export const STAGES = ['', 'Onboarding email', 'Requirements', 'Quotation', 'Documents', 'Scope and Jira', 'Development', 'QA', 'Vetting', 'Delivery', 'Delivered'];

export type Part = { id: string; label: string; type: 'text' | 'tel' | 'email' | 'time' | 'number' | 'long' | 'choice' | 'checks'; options?: string[]; required?: boolean; group?: string; placeholder?: string };
/** A question is one input, or (with `parts`) a small form whose parts are stored under their own ids and summarised into form[id] by `sum`. */
export type Question = { id: string; label: string; type: 'choice' | 'checks' | 'text' | 'long' | 'url' | 'date' | 'number' | 'file' | 'parts'; options?: string[]; groups?: Record<string, string[]>; required?: boolean; note?: string; parts?: Part[]; sum?: (f: Record<string, any>) => string };
export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const EXISTING_NUMBER = 'Use an existing virtual number';
const contact = (k: string, group: string): Part[] => [
  { id: `q21_${k}_name`, label: 'Name', type: 'text', required: true, group },
  { id: `q21_${k}_email`, label: 'Email', type: 'email', required: true, group },
  { id: `q21_${k}_phone`, label: 'Phone', type: 'tel', required: true, group, placeholder: '+91 98765 43210' },
];
// ponytail: languages (q3, q4) are free text until the supported-language list is confirmed; then make q3 'checks'.
export const FORM: Question[] = [
  { id: 'q1', label: 'Voice of the AI agent', type: 'choice', options: ['Male', 'Female'], required: true },
  { id: 'q2', label: 'Name the agent should call itself', type: 'text', required: true },
  { id: 'q3', label: 'Languages the agent should speak', type: 'text', required: true, note: 'Separate with commas' },
  { id: 'q4', label: 'Language the conversation starts in', type: 'text', required: true },
  { id: 'q5', label: 'Call direction', type: 'checks', options: ['Inbound', 'Outbound'], required: true },
  { id: 'q6', label: 'How long should a call last?', type: 'choice', options: ['2 minutes', '3 minutes', '5 minutes', 'Other'], required: true },
  { id: 'q7', label: 'Existing call recordings', type: 'file', note: 'Used to shape how the agent speaks' },
  { id: 'q8', label: 'Website link', type: 'url', required: true },
  { id: 'q9', label: 'FAQs your customers ask', type: 'long', required: true, note: 'Type them here, or upload a file under question 10' },
  { id: 'q10', label: 'PDFs, brochures, one-pagers', type: 'file', note: "These become the agent's knowledge base" },
  { id: 'q11', label: 'Expected delivery date', type: 'date', required: true },
  { id: 'q12', label: 'Use cases', type: 'checks', options: ALL_USE_CASES, groups: SEGMENTS, required: true },
  { id: 'q13', label: 'Expected number of calls', type: 'parts', required: true, parts: [
    { id: 'q13_n', label: 'Number of calls', type: 'number', required: true, placeholder: '200' },
    { id: 'q13_per', label: 'Per', type: 'choice', options: ['Per day', 'Per month'], required: true },
  ], sum: (f) => (f.q13_n && f.q13_per ? `${f.q13_n} ${String(f.q13_per).toLowerCase()}` : '') },
  { id: 'q14', label: 'Working days and hours', type: 'parts', required: true, parts: [
    { id: 'q14_days', label: 'Working days', type: 'checks', options: DAYS, required: true },
    { id: 'q14_from', label: 'Opens at', type: 'time', required: true },
    { id: 'q14_to', label: 'Closes at', type: 'time', required: true },
    { id: 'q14_after', label: 'Outside these hours, the agent should', type: 'choice', options: ['Take a message', 'Offer a callback in working hours', 'Say we are closed and share the hours', 'Keep answering as usual'], required: true },
  ], sum: (f) => (f.q14_days?.length && f.q14_from && f.q14_to ? `${f.q14_days.join(', ')}, ${f.q14_from} to ${f.q14_to}.${f.q14_after ? ` Outside these hours: ${String(f.q14_after).toLowerCase()}.` : ''}` : '') },
  { id: 'q15', label: 'Hand-off to a person', type: 'parts', required: true, note: 'Who the agent transfers a call to', parts: [
    { id: 'q15_name', label: "Person's name", type: 'text', required: true },
    { id: 'q15_phone', label: 'Phone number to transfer to', type: 'tel', required: true, placeholder: '+91 98765 43210' },
    { id: 'q15_when', label: 'When should the agent transfer the call?', type: 'long', required: true, placeholder: 'For example: when the caller asks for a person, or is upset' },
  ], sum: (f) => (f.q15_name && f.q15_phone ? `Transfer to ${f.q15_name} on ${f.q15_phone}.${f.q15_when ? ` When: ${f.q15_when}` : ''}` : '') },
  { id: 'q16', label: 'Opening line and tone', type: 'parts', parts: [
    { id: 'q16_line', label: 'Opening line', type: 'text', placeholder: 'For example: Hello, thank you for calling Acme. How can I help?' },
    { id: 'q16_tone', label: 'Tone', type: 'choice', options: ['Formal', 'Friendly', 'Warm and empathetic', 'Energetic', 'Calm and reassuring'] },
  ], sum: (f) => [f.q16_line && `Opening line: ${f.q16_line}`, f.q16_tone && `Tone: ${f.q16_tone}`].filter(Boolean).join('\n') },
  { id: 'q17', label: 'Systems to connect', type: 'checks', options: ['CRM', 'Calendar', 'WhatsApp', 'Other'] },
  { id: 'q18', label: 'Phone number', type: 'parts', required: true, parts: [
    { id: 'q18_choice', label: 'Which number should the agent use?', type: 'choice', options: [EXISTING_NUMBER, 'Need a new virtual number'], required: true },
    { id: 'q18_number', label: 'Your existing virtual number', type: 'tel', placeholder: 'Only if you chose the first option' },
  ], sum: (f) => (f.q18_choice === EXISTING_NUMBER && f.q18_number ? `${f.q18_choice}: ${f.q18_number}` : f.q18_choice ?? '') },
  { id: 'q19', label: 'Topics the agent must avoid', type: 'long' },
  { id: 'q20', label: 'What does a successful call look like?', type: 'checks', options: ['Booked', 'Resolved', 'Qualified', 'Reminded', 'Other'], required: true },
  { id: 'q21', label: 'Your contacts', type: 'parts', required: true, parts: [...contact('a', 'Person for approvals'), ...contact('t', 'Person for technical questions')],
    sum: (f) => (f.q21_a_name && f.q21_t_name ? `Approvals: ${f.q21_a_name}, ${f.q21_a_email}, ${f.q21_a_phone}\nTechnical: ${f.q21_t_name}, ${f.q21_t_email}, ${f.q21_t_phone}` : '') },
  { id: 'q22', label: 'Permission to use the uploads', type: 'checks', options: ['I confirm we have the right to share these recordings and files'], required: true },
];
const empty = (v: any) => !(Array.isArray(v) ? v.length : String(v ?? '').trim());
export const missingAnswers = (form: Record<string, any>) =>
  FORM.filter((q) => (q.parts ? q.parts.some((p) => p.required && empty(form[p.id])) : q.required && empty(form[q.id])));

const digits = (v: string) => v.replace(/\D/g, '').length;
const okPhone = (v: string) => /^\+?[0-9][0-9 ()-]*$/.test(v) && digits(v) >= 7 && digits(v) <= 15;
const okEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
const okUrl = (v: string) => { try { const u = new URL(v); return /^https?:$/.test(u.protocol) && u.hostname.includes('.'); } catch { return false; } };
/** Answers that are filled in but wrong (format, range, contradictions). Empty answers are `missingAnswers`' job. `today` is YYYY-MM-DD in the app's time zone. */
export function formProblems(form: Record<string, any>, today: string): string[] {
  const out: string[] = [];
  const check = (id: string, label: string, type: string) => {
    const v = form[id];
    if (empty(v) || Array.isArray(v)) return;
    if (type === 'tel' && !okPhone(v)) out.push(`${label}: enter a phone number with 7 to 15 digits, for example +91 98765 43210`);
    if (type === 'email' && !okEmail(v)) out.push(`${label}: enter a valid email address`);
    if (type === 'url' && !okUrl(v)) out.push(`${label}: enter a full web address starting with https://`);
    if (type === 'time' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) out.push(`${label}: enter a time such as 09:30`);
    if (type === 'number' && !(/^\d{1,7}$/.test(v) && Number(v) > 0)) out.push(`${label}: enter a whole number above 0`);
    if (type === 'date' && !(/^\d{4}-\d\d-\d\d$/.test(v) && !isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v))) out.push(`${label}: enter a real date`);
    else if (type === 'date' && v < today) out.push(`${label}: choose today or a later date`);
  };
  for (const q of FORM) {
    if (q.parts) for (const p of q.parts) check(p.id, `${q.label}, ${p.group ? `${p.group.toLowerCase()}, ` : ''}${p.label.toLowerCase()}`, p.type);
    else check(q.id, q.label, q.type);
  }
  if (form.q14_from && form.q14_to && form.q14_from >= form.q14_to) out.push('Working days and hours: the closing time must be after the opening time');
  if (form.q18_choice === EXISTING_NUMBER && empty(form.q18_number)) out.push('Phone number: enter your existing virtual number');
  if (/^\d+$/.test(form.q2 ?? '')) out.push('Name the agent should call itself: enter a name, not a number');
  return out;
}

export const QA_CHECKS = [
  'The agent uses the agreed name and voice.',
  'It starts in the agreed language and handles every other selected language.',
  "It answers the client's FAQs correctly from the knowledge base.",
  'When it does not know, it says so and offers a hand-off. It does not invent an answer.',
  "The hand-off reaches the client's number.",
  'Calls stay within the agreed length.',
  'It stays away from the topics the client listed.',
  'Inbound and outbound both work, where both were selected.',
  'Each integration works end to end.',
  'It behaves as agreed outside working hours.',
  'It copes with interruptions, silence and a noisy line.',
  'The recording, transcript and summary of each call are saved.',
];

const sign = '\n\nRegards,\n{owner_name}\nTring Tring';
// [code, name, subject, body, follow-up days]
export const TEMPLATES: [string, string, string, string, string][] = [
  ['L1', 'Welcome', 'Thanks for your interest in Tring Tring', 'Hi {first_name},\n\nThanks for your interest in Tring Tring, our AI voice agent for business calls.\n\nYou will get a short call from our AI agent on {phone} shortly, so you can hear it for yourself.' + sign, ''],
  ['L2', 'We tried reaching you', 'We tried calling you about Tring Tring', 'Hi {first_name},\n\nYou showed interest in Tring Tring, our AI voice agent for business calls. We called you on {phone} and could not get through.\n\nI would like to understand what {company} needs and show you a short demo built for your business.\n\nReply to this email with a good time to call.' + sign, '3,7'],
  ['L3', 'Call recap', 'Next step after our call', 'Hi {first_name},\n\nThanks for speaking with our AI agent. The next step is a short demo built around {company}.\n\nReply to this email with a time that suits you and I will set it up.' + sign, '2'],
  ['L4', 'Demo confirmation', 'Your Tring Tring demo: {demo_time}', 'Hi {first_name},\n\nYour demo is confirmed for {demo_time}.\n\nI will show you an AI agent set up for {company} and answer your questions.' + sign, ''],
  ['L5', 'Missed demo', 'Sorry we missed you', 'Hi {first_name},\n\nWe missed you at the demo. Reply to this email with a new time and I will rebook it.' + sign, '2'],
  ['L6', 'Post-demo follow-up', 'Your Tring Tring demo: next steps', 'Hi {first_name},\n\nThanks for your time on the demo. Your demo agent stays available if you want to try it again.\n\nReply to this email with any questions, or tell me when you would like to go ahead.' + sign, '2,5,10'],
  ['L7', 'Requirements-call invite', 'Planning your Tring Tring agent', 'Hi {first_name},\n\nGreat to have you on board. The next step is a requirements call to plan your agent.\n\nPlease have these ready: the calls you want handled, the languages, and any existing call recordings.\n\nReply to this email with a time that suits you.' + sign, '2'],
  ['L8', 'Onboarding', 'Welcome to Tring Tring: your next steps', 'Hi {first_name},\n\nWelcome aboard. We are ready to start building the AI voice agent for {company}.\n\nStep one is a short form about how you want your agent to sound and work:\n{form_link}\nYou can save it and come back.\n\nPlease keep these ready: any existing call recordings, your website link, customer FAQs, and any PDFs or brochures about your business.\n\nWe will also send our NDA for your signature, the contract for your review, and our refund, privacy and data retention policies.\n\nOnce the form is in, we send your quotation. Devansh is your contact from here.' + sign, ''],
  ['L9', 'Nurture check-in', 'Checking in from Tring Tring', 'Hi {first_name},\n\nYou asked us to check back around now. Is this a better time to look at an AI voice agent for {company}?\n\nReply to this email and I will pick it up from where we left off.' + sign, '7'],
  ['L10', 'Closing note', 'Thank you from Tring Tring', 'Hi {first_name},\n\nThanks for the time you gave us. We will not follow up further.\n\nIf things change, reply to this email and we will pick it up again.' + sign, ''],
  // D1 wording is a neutral starting point; edit it on the Email templates page.
  ['D1', 'Delivery', 'Your Tring Tring voice agent is live', 'Hi {first_name},\n\nYour AI voice agent for {company} has been delivered. Here are the details you will use:\n{live_details}\n\nYour delivery pack, and a way to raise any issue with us, are on your page:\n{form_link}\n\nWe will call you in a week to see how it is going.' + sign, ''],
  ['Q1', 'Quotation', 'Your Tring Tring quotation', 'Hi {first_name},\n\nYour quotation for {company} is ready. You can view it, accept it or ask for changes here:\n{form_link}' + sign, '3,7'],
];
