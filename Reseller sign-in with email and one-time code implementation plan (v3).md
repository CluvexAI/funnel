# Reseller sign-in with email and one-time code: implementation plan (v3)

Nov 6, 2026 · @Tanmoy Mondal

A reseller signs in by typing their email and entering the 6-digit code sent to that inbox, and then lands on the Apps Dashboard from your screenshot. The same sign-in works for a 15-day trial account and for a paid one-year account, so converting from trial to paid never changes how they get in. This version replaces the earlier plan and adds the paid-customer route into the Reselling Program.

## How accounts work

Every person who uses the dashboard has one account with one email. What differs is its **state** and whether it belongs to the **Reselling Program**.

| State | How it starts | How it ends |
| --- | --- | --- |
| Trial | Application approved (or a trial given by a reseller); lasts 15 days | They take the one-year subscription (becomes Paid) or day 15 passes (becomes Expired) |
| Paid | One-year subscription confirmed; the year runs from payment | Renewed (stays Paid) or the year ends (becomes Expired) |
| Expired | Trial or year ran out | Subscription taken or renewed |
| Suspended | Admin action at any time | Admin lifts it |

### Two ways into the Reselling Program

|  | New person | Existing paid customer |
| --- | --- | --- |
| Starts with | The signup link, then an application | A "Join the Reselling Program" card inside their dashboard, or the same signup link using their account email |
| On approval | A Trial account and login are created and emailed | Program access is switched on for the account they already have. No second login, no new trial; their paid year is untouched |
| Sign-in | Email and code | Email and code, exactly as before |
| Afterwards | Gives 15-day trials and sells paid accounts | Same |

Matching on email is what makes the second route work: if the application email already belongs to an account, the system joins the two instead of creating a duplicate.

### Converting trial to paid

When a Trial account takes the one-year subscription, the account keeps its data, login and program membership. Only its state and end date change. Phase 5 below starts with an admin "Mark as paid" button and adds online payment after.

### Trials a reseller gives

My reading of your message: when a reseller gives a 15-day trial, the person receives a Trial account of the same product, linked to that reseller. If they later take the subscription, the sale is recorded and the commission is split as the Reselling page already does. They sign in the same way. Please confirm this reading under the decisions.

## The sign-in flow

1. The person opens /login ("Log in or Sign up"), types their email and presses **Send sign-in code**.
2. The page always shows "If that email has an account, a code is on its way". A code is emailed only when the account is allowed to sign in.
3. The "Check your email" screen shows six boxes in two groups of three, an **Edit** link to correct the email, and **Resend** after 60 seconds. Pasting the whole code fills all boxes.
4. A correct code opens the normal sign-in cookie and takes them to the Apps Dashboard.

The login page has no self-service sign-up. Under the email box it says "Not a reseller yet? Apply", which links to the signup funnel.

| Email belongs to | Code sent | Result after the code |
| --- | --- | --- |
| Trial or Paid account | Yes | Apps Dashboard |
| Expired account | Yes | Dashboard locked to viewing and renewing |
| Suspended account | No | Nothing; same generic message |
| Unknown email | No | Nothing; same generic message |
| Admin | No | Admins keep password and authenticator, so a stolen mailbox never opens an admin |

## One-time code rules

A 6-digit code has a million values, so the rules around it matter more than the code itself.

| Rule | Setting |
| --- | --- |
| Code | 6 digits from a cryptographic random source |
| Storage | An HMAC of the code with a server secret and the account id; never the plain code |
| Lifetime | 10 minutes, single use |
| Wrong guesses | 5 per code, then that code is dead |
| Resend | 60 seconds between codes; at most 5 per email per hour; a new code cancels the old one |
| Address limits | The existing 30 attempts per 15 minutes per IP, plus the existing account lockout |
| Answers | Same message and similar timing whether or not the email has an account |
| Session | Existing cookie: 12 hours, or 14 days with "keep me signed in" |
| Side effect | A correct code proves the mailbox, so the email counts as verified |

## What the dashboard shows after sign-in

The layout is your screenshot, filled from the account's own records. The admin's restrictions decide which tools are on and the limits shown (for example active pages "3 / 3").

| Account | Top banner | Subscribe or renew | Reselling Program menu |
| --- | --- | --- | --- |
| Trial | "Trial ends in N days" with a Subscribe for 1 year button | Yes | Shown if they are in the program |
| Paid | The renewal banner from your screenshot, only in the last 7 days of the year | Renew Now | Shown if in the program, otherwise a "Join the Reselling Program" card |
| Expired | "Your account has lapsed" with a Subscribe button | Yes; everything else locked | Hidden |

Two parts of the screenshot are placeholders today and must come from real records: the figures (2,847 leads, ₹90,000 earned, 1,240 credits) and the Projected amount in the top bar.

The dashboard needs each account to have its own workspace of data. That is the largest piece of work in the whole project and is covered by the workspace phases in the earlier plan (the existing data becomes Tanmoy's Company workspace). **Sign-in does not wait for it.** Until a reseller's dashboard is ready they land on the Reselling page, which is already limited to their own network.

## What changes in the code

### Account type

The sign-in system has three kinds today: admin, reseller and client. Every dashboard user, trial or paid, program member or not, now needs to sign in the same way. Recommended: one kind for all dashboard users (renamed "member"), with the program as a setting on the account rather than a separate kind. Existing reseller accounts convert to it.

### Fields added to the account

| Field | Meaning |
| --- | --- |
| Password | May be empty: these accounts have no password |
| State | trial, paid, expired or suspended |
| Trial end and paid-until dates | Drive the banners and the lock at expiry |
| In Reselling Program | Yes or no, plus the reseller record it points to |
| Sponsor | Who invited them (a reseller, or the Company when the code is unknown) |
| Workspace | Their own data space, created at approval |

The account state is the single source of truth. The reselling data keeps commissions and the sponsor tree; it stops deciding who may sign in.

## Build plan

The auth files are also being changed for email verification, so each phase builds on the current service.ts and store.ts.

| Phase | Delivers | Main files |
| --- | --- | --- |
| 1. Account model | The fields above; accounts without a password; password sign-in refuses them | lib/auth/store.ts, service.ts, password.ts, policy.ts |
| 2. One-time code service | Code store inside the auth data, request and verify, the rules above, two routes, the email | lib/auth/otp.ts (new), app/api/auth/otp/request and verify (new) |
| 3. Login screens | Email screen, six-box code screen with paste, auto-submit and resend timer, "Apply" link, "Admin? Sign in with password" link | app/login/page.tsx, a code-input component |
| 4. Approval and joining | Approving an application creates the Trial account, or switches on the program for a matching existing account, then emails them; re-running resends the invite; the paid-customer "Join" card and its request | lib/reselling/provision.ts (new), app/api/reselling/applications/\[id\]/approve (new), the Reselling page |
| 5. Subscription state | Trial to Paid on the one-year subscription (admin "Mark as paid" first, online payment after), expiry job, renewal and trial banners | lib/auth/service.ts, the payments code, dashboard layout |
| 6. Landing and gating | After sign-in go to the dashboard (or the Reselling page until the dashboard is ready); the console lets members into the pages their account allows; expired accounts locked to renewal | proxy.ts, app/(console)/layout.tsx |
| 7. Admin controls | Reseller list shows state and dates; extend trial, activate, suspend, resend invite | app/(console)/reselling/page.tsx |
| 8. Tests and rollout | The tests below, then a staging run with a real mailbox | lib/auth/**tests**, lib/reselling/**tests** |

Phases 1 to 3 give you working email-code sign-in. Phase 4 connects approval to it. The dashboard itself follows the workspace phases.

## Risks and tests

- **Duplicate accounts.** A paid customer who applies with a different email than their account would get a second account. Joining from the card inside their dashboard avoids this because it is already signed in.
- **Wrong or shared email.** The first code proves the mailbox. A typo at signup means the welcome email never arrives; the admin screen shows a failed send and can resend or correct the address.
- **Email delivery.** Codes depend on a working sender. Production needs APP\_BASE\_URL and a verified sender, and the admin keeps a manual fallback.
- **Save race.** The approval must wait until the new reseller record has reached the server, otherwise it creates a login with nothing behind it.
- **Locked-out expired accounts.** They can still sign in to renew, so a lapsed payment never strands someone.

Tests: code is single use, expires at 10 minutes, dies after 5 wrong tries; resend cooldown and hourly cap; stored value is not the plain code; unknown, suspended and admin emails get the identical answer and no code; trial, paid and expired accounts land where the table says; approving twice makes one account; approving an email that already has an account joins it; trial converts to paid without losing data or login; a trial past day 15 becomes expired; a paid year past its end becomes expired.

## Decisions I need from you

1. **Trials a reseller gives.** Is my reading right that each trial is a Trial account of the product, linked to the reseller who gave it?
2. **Paid customers joining.** Approve each one by hand (recommended at first) or switch the program on automatically?
3. **Account type.** One "member" kind for all dashboard users (recommended), or keep resellers as a separate kind?
4. **The one-year subscription.** What is the price, and who is paid: online checkout, or manual "Mark as paid" at first?
5. **After expiry.** How many days is the data kept, and where does the Renew button go?
6. **Landing page.** Should the first release land resellers on the Reselling page until the dashboard is ready (recommended)?
7. **Email sender.** Which address and domain should the codes come from?
