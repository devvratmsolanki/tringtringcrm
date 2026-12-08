// Starting text for every client-facing document in SOP 2. Each is copied into the database once and then edited on
// the Templates page; this file is only the first draft.
//
// Format: "# " heading, "## " sub-heading, "- " bullet, blank line between paragraphs.
// {name} is filled from the client record and Settings. [[...]] marks a decision only the business can make: it prints
// highlighted until someone replaces it on the Templates page. These are working drafts, not legal advice.

export type DocDef = {
  code: string; title: string;
  from: number;   // the onboarding stage from which the client sees it on their link
  sign: boolean;  // the client signs it and uploads the signed copy
  body: string;
};

export const DOC_DEFAULTS: DocDef[] = [
  { code: 'checklist', title: 'Onboarding checklist', from: 1, sign: false, body: `Welcome to {company}. This is what happens from here and what we need from {client_company}.

# What happens next
- You fill in the requirements form on your private link: {form_link}
- We send your quotation on the same link. You accept it or ask for changes there.
- You sign the non-disclosure agreement and the service agreement.
- We write the scope, build your AI voice agent, test it and have it checked by a second person.
- We go live, walk you through it on a delivery call and hand over the delivery pack.

# Please keep these ready
- Recordings of real calls your team handles today, if you have them.
- Your website link and the questions your customers ask most.
- PDFs, brochures and one-pagers about your products or services.
- The name and phone number of the person calls should be transferred to.
- One contact for approvals and one for technical questions.

# Documents on your link
- Non-disclosure agreement, for signature.
- Service agreement, for signature once the quotation is accepted.
- Refund and cancellation policy, privacy policy and data retention policy.

Your contact for onboarding is {delivery_lead}. Support: {support_email} {support_phone}.` },

  { code: 'nda', title: 'Mutual non-disclosure agreement', from: 1, sign: true, body: `This agreement is made on {date} between {company}, {company_address} ("{company_short}") and {client_company}, {client_address} ("the Client"). Each is a "party".

# 1. Purpose
The parties will share information so that {company_short} can assess, build and run an AI voice calling agent for the Client ("the Purpose").

# 2. Confidential information
Confidential information is anything one party discloses to the other for the Purpose that is marked confidential or that a reasonable person would treat as confidential. It includes call recordings, transcripts, customer data, pricing, business plans, product designs, prompts and technical methods.

# 3. Obligations
- Use the other party's confidential information only for the Purpose.
- Share it only with employees and contractors who need it for the Purpose and are bound by obligations at least as strict as these.
- Protect it with at least the care used for one's own confidential information, and no less than reasonable care.
- Tell the other party promptly on learning of any unauthorised use or disclosure.

# 4. Exclusions
These obligations do not apply to information that is or becomes public without breach, was already lawfully known to the receiving party, is independently developed without use of the confidential information, or is received lawfully from a third party. A party may disclose information when the law requires it, after giving the other party notice where that is permitted.

# 5. Personal data
Where confidential information includes personal data of callers or customers, the receiving party will process it only for the Purpose and in line with applicable data protection law, including the Digital Personal Data Protection Act, 2023 where it applies.

# 6. Term
This agreement starts on the date above. The obligations continue for [[number of years, for example 3]] years after the last disclosure, and for trade secrets for as long as they remain trade secrets.

# 7. Return or destruction
On written request, each party will return or destroy the other's confidential information within [[number]] days, except copies it must keep by law.

# 8. General
No licence or ownership passes under this agreement. Neither party is obliged to enter into any further agreement. This agreement is governed by the laws of India, and the courts at {jurisdiction} have exclusive jurisdiction. Changes must be in writing and signed by both parties.` },

  { code: 'contract', title: 'Service agreement', from: 4, sign: true, body: `This agreement is made on {date} between {company}, {company_address}, GSTIN {company_tax_id} ("{company_short}") and {client_company}, {client_address} ("the Client").

# 1. Services
{company_short} will build, deploy and support an AI voice calling agent for the Client as described in quotation {quote_ref} and the statement of work that follows it. The statement of work is part of this agreement.

# 2. Fees and payment
- Fees: {quote_total} including taxes, as itemised in quotation {quote_ref}.
- Payment terms: {payment_terms}.
- Invoices are payable by the due date shown on each invoice. Amounts unpaid after the due date carry interest at [[rate]] per month.
- Taxes are charged as applicable under GST law.
- Usage charges, where quoted per minute or per call, are billed [[monthly in arrears / as quoted]].

# 3. Timeline
Delivery is planned for {timeline}, counted from the later of the signature of this agreement and the receipt of everything listed under "What the Client provides". Delays in receiving that material move the delivery date by the same number of days.

# 4. What the Client provides
- Accurate answers in the requirements form, and the recordings, FAQs and documents the agent is to be built from.
- Confirmation that it has the right to share those materials and to have its callers' calls handled and recorded by an automated agent.
- Timely feedback and one named contact for approvals.

# 5. Acceptance
{company_short} tests the agent against the acceptance criteria in the statement of work before delivery. The Client has [[number, for example 7]] days after delivery to report in writing any failure against those criteria. With no such report the agent is accepted.

# 6. Changes
A request outside the statement of work is a change request. {company_short} quotes it separately, and work on it starts after the Client accepts that quotation.

# 7. Support
Support after delivery is described in the support and maintenance terms.

# 8. Intellectual property
The Client owns its own data, recordings and documents. {company_short} owns its platform, software, models, prompts and methods. On full payment the Client receives a right to use the delivered agent for its own business for as long as it pays the applicable fees.

# 9. Confidentiality and data protection
The non-disclosure agreement between the parties applies. Personal data is handled as described in the privacy policy and the data retention policy.

# 10. Compliance with calling rules
The Client is responsible for having a lawful basis to call or be called by its customers, including consent and do-not-disturb rules that apply to its calls. {company_short} will follow the Client's reasonable written instructions on calling hours and opt-outs.

# 11. Warranties and liability
{company_short} will perform the services with reasonable skill and care. An AI agent can make mistakes; the Client should not use it for decisions that need professional judgement without a human check. Neither party is liable for indirect or consequential loss. Each party's total liability under this agreement is limited to [[cap, for example the fees paid in the 12 months before the claim]].

# 12. Term and termination
This agreement starts on signature and continues until delivery and for any paid subscription period after it. Either party may end it on [[number]] days' written notice, or immediately if the other party materially breaches it and does not fix the breach within [[number]] days of notice. Fees for work done up to termination remain payable. Refunds follow the refund and cancellation policy.

# 13. General
This agreement, the quotation, the statement of work and the policies named above are the whole agreement between the parties. It is governed by the laws of India, and the courts at {jurisdiction} have exclusive jurisdiction. Notices are sent by email to the contacts each party has given.` },

  { code: 'sow', title: 'Statement of work', from: 6, sign: false, body: `Statement of work under the service agreement between {company} and {client_company}. Reference: quotation {quote_ref}.

# 1. The agent
- Name: {agent_name}
- Voice: {agent_voice}
- Languages: {languages}
- Call direction: {call_direction}
- Working days and hours: {working_hours}
- Phone number: {phone_number}

# 2. Use cases
{use_cases}

# 3. In scope
{scope_in}

# 4. Out of scope
{scope_out}

# 5. Assumptions
{assumptions}

# 6. What the Client still has to provide
{client_to_provide}

# 7. Acceptance criteria
The agent is tested against these before delivery:

{acceptance_criteria}

# 8. Delivery date
{due_date}

Anything not listed under "In scope" is a change request and is quoted separately.` },

  { code: 'refund', title: 'Refund and cancellation policy', from: 1, sign: false, body: `This policy explains when {company} returns money to a client. It forms part of the service agreement.

# 1. Cancelling before work starts
If the Client cancels in writing before scope analysis starts, {company} refunds [[percentage]] of any advance paid.

# 2. Cancelling during the build
If the Client cancels after scope analysis has started, the fees for work already done are not refundable. {company} refunds any amount paid beyond that, worked out as [[basis, for example the stage reached]].

# 3. After delivery
Setup and build fees are not refundable once the agent is delivered and accepted. A failure against the acceptance criteria is fixed under support at no charge.

# 4. Subscription and usage charges
Recurring platform fees are billed [[in advance / in arrears]] and are [[not refundable for the period already started]]. Unused prepaid calling minutes are [[refunded / carried forward / forfeited after N months]].

# 5. If we cannot deliver
If {company} cannot deliver the agreed scope for reasons within its control, the Client may cancel and receive a refund of the fees paid for the undelivered part.

# 6. How refunds are paid
Approved refunds are paid to the original payer by bank transfer within [[number]] working days. To request one, write to {support_email}.` },

  { code: 'privacy', title: 'Privacy policy', from: 1, sign: false, body: `This policy explains how {company} handles personal data when it builds and runs an AI voice agent for a client.

# 1. Who is responsible
For callers' data, the Client decides why and how it is used and {company} processes it on the Client's instructions. For the Client's own contacts (names, emails, phone numbers of its staff), {company} is responsible.

# 2. What we process
- Client contacts: name, role, email, phone.
- Callers: phone number, voice recording, transcript, call summary and anything the caller says during the call.
- Materials the Client gives us: recordings, FAQs, documents and website content.

# 3. Why we process it
- To build, test, run and improve the Client's agent.
- To give the Client recordings, transcripts and summaries of its calls.
- To provide support, send invoices and meet legal obligations.

We do not sell personal data, and we do not use one client's call data to build another client's agent.

# 4. Where it is kept and who can see it
Data is stored with [[hosting provider and region]]. Access is limited to {company} staff who need it for the Client's project, and to the sub-processors listed here: [[list of sub-processors, for example telephony, speech and AI model providers]].

# 5. Security
We use access controls, encrypted connections and private, unguessable links for client pages. We tell the Client without undue delay if we learn of a breach affecting its data.

# 6. How long we keep it
See the data retention policy.

# 7. Rights and requests
A person may ask to see, correct or erase their personal data, or withdraw consent. Callers should contact the Client; we help the Client respond. Requests to {company} go to {grievance_contact}.

# 8. Calls and consent
Callers are told [[at the start of the call]] that they are speaking with an automated agent and that the call may be recorded. The Client is responsible for having a lawful basis to make or receive those calls.

# 9. Changes
We post changes to this policy on the Client's link and tell the Client's approval contact by email.` },

  { code: 'retention', title: 'Data retention policy', from: 1, sign: false, body: `This policy sets how long {company} keeps the data it handles for a client, and what happens to it afterwards.

# 1. Retention periods
- Call recordings: [[period, for example 90 days]] from the date of the call.
- Transcripts and call summaries: [[period]].
- Materials supplied for the knowledge base: for as long as the agent is live, then [[period]].
- The Client's requirements, quotation, agreement and invoices: [[period, at least what tax law requires]].
- Support tickets: [[period]] after they are closed.

# 2. Shorter or longer periods
The Client may ask in writing for a shorter period for recordings and transcripts. A longer period is agreed in writing and may be charged for.

# 3. At the end of the agreement
Within [[number]] days of the agreement ending, {company} gives the Client a copy of its recordings, transcripts and knowledge-base materials on request, then deletes them, except what the law requires it to keep.

# 4. Deletion
Deletion means removal from live systems, and from backups as those backups expire, within [[number]] days.

# 5. Legal holds
Data needed for a dispute or required by a lawful order is kept until that need ends, even if a period above has passed.

Questions about this policy go to {grievance_contact}.` },

  { code: 'support', title: 'Support and maintenance terms', from: 4, sign: false, body: `These terms describe the help {client_company} receives after its agent is delivered. They form part of the service agreement.

# 1. How to ask for help
Raise an issue on your private link: {form_link}. For anything urgent, also contact {support_email} {support_phone}. Support hours: {support_hours}.

# 2. What is covered
- A fault: the agent does not do something listed in the statement of work, or fails an acceptance criterion.
- Updates to the knowledge base with new answers, files or prices you send us, up to [[number]] updates a month.
- Help with reading recordings, transcripts and call summaries.

# 3. What is not covered
A new use case, language, integration or call flow is a change request. We quote it separately and start after you accept.

# 4. Priorities and response times
- Urgent (the agent is not answering or is giving harmful answers): first response within [[time]], fix or workaround within [[time]].
- High (a main use case is failing for some callers): first response within [[time]], fix within [[time]].
- Normal (a minor fault or a knowledge-base update): first response within [[time]], fix within [[time]].
- Low (a question or a cosmetic issue): first response within [[time]].

Times run during support hours.

# 5. Check-ins
We call you 7 days and 30 days after delivery to review how the agent is doing.

# 6. Support period
Support is included for [[period]] from delivery. After that it continues [[under the monthly platform fee / under a separate support plan]].

# 7. Escalation
If an issue is not moving, write to {delivery_lead} and then to {signatory_name}, {signatory_title}.` },

  { code: 'usage', title: 'How to use your agent', from: 10, sign: false, body: `# Starting and receiving calls
[[Explain how calls reach the agent: the live number, forwarding from the client's existing number, or how outbound calls are scheduled.]]

# Recordings, transcripts and summaries
[[Explain where the client finds them, who has access, and how long they stay available.]]

# Updating what the agent knows
Send new answers, prices, files or policy changes to your {company} contact or raise them on your link. We confirm when the update is live.

# When the agent hands a call to a person
The agent transfers calls as you specified in the requirements form. If the person or number changes, tell us before the change takes effect.

# If something goes wrong
Raise an issue on your link: {form_link}. If the agent must stop taking calls at once, call {support_phone}.` },

  { code: 'accept', title: 'Delivery acceptance certificate', from: 10, sign: true, body: `Client: {client_company}

Agent: {agent_name}

Delivered on: {delivered_on}

Live details: {live_details}

Reference: quotation {quote_ref} and the statement of work under the service agreement.

# Confirmation
The Client confirms that:
- The AI voice agent described in the statement of work has been delivered and is live.
- It has received the delivery pack, including the test report and the support and maintenance terms.
- The agent has been demonstrated on a delivery call.
- The agent meets the acceptance criteria in the statement of work, except for the items listed below.

# Open items, if any
[[The client writes any open items here before signing, or "None".]]

Signing this certificate does not affect the Client's right to support under the support and maintenance terms.` },

  { code: 'change', title: 'Change request form', from: 10, sign: true, body: `Use this form to ask for something beyond the statement of work. You can also raise it on your link: {form_link}.

Client: {client_company}

Agent: {agent_name}

# 1. What you would like changed or added
[[Describe the new use case, language, integration, call flow or behaviour.]]

# 2. Why it is needed
[[The business reason, and what happens today without it.]]

# 3. When you need it
[[Preferred date.]]

# 4. Who approved this request on your side
[[Name and role.]]

# What happens next
{company} reviews the request, replies with a quotation and a delivery date, and starts work after you accept the quotation. Work in progress under the current scope is not affected unless we tell you otherwise.` },
];
