// The columns of "Export prospect list" on the Reports page: what each campaign did for a recipient (Campaign metrics) and who the recipient is
// (Recipient's info). The first three recipient columns are always included. Pure: shared by the dialog and the server.

export interface ReportColumn { key: string; label: string; locked?: boolean }

export const CAMPAIGN_COLUMNS: ReportColumn[] = [
  { key: "campaignName", label: "Campaign name" }, { key: "campaignUrl", label: "Campaign URL" }, { key: "contacted", label: "Contacted" },
  { key: "contactedEmail", label: "Contacted by email" }, { key: "contactedLinkedin", label: "Contacted by LinkedIn" }, { key: "replied", label: "Replied" },
  { key: "delivered", label: "Delivered" }, { key: "bounced", label: "Bounced" }, { key: "opens", label: "Opens" },
  { key: "clicks", label: "Clicks" }, { key: "replies", label: "Replies" }, { key: "unsubscribed", label: "Unsubscribed" },
  { key: "autoReplied", label: "Auto-replied" }, { key: "repliedLinkedin", label: "Replied via LinkedIn" }, { key: "connectionReplies", label: "Connection request replies" },
  { key: "messageReplies", label: "Message replies" }, { key: "inmailReplies", label: "InMail replies" }, { key: "connectionRequests", label: "Connection requests" },
  { key: "messagesSent", label: "Messages sent" }, { key: "profileViews", label: "Profile views" }, { key: "likes", label: "Likes" },
  { key: "follows", label: "Follows" }, { key: "inmails", label: "InMails" }, { key: "endorsements", label: "Endorsements" },
];

export const RECIPIENT_COLUMNS: ReportColumn[] = [
  { key: "name", label: "Prospect name", locked: true }, { key: "email", label: "Email Address", locked: true }, { key: "linkedin", label: "LinkedIn URL", locked: true },
  { key: "phone", label: "Phone" }, { key: "industry", label: "Industry" }, { key: "country", label: "Country" },
  { key: "location", label: "Location" }, { key: "company", label: "Company" }, { key: "title", label: "Job position" },
  { key: "website", label: "Website" }, { key: "hqPhone", label: "Company HQ phone" }, { key: "cluvexUrl", label: "Cluvex URL" },
  { key: "interest", label: "Interest level" },
];

export const ALL_COLUMN_KEYS: string[] = [...CAMPAIGN_COLUMNS, ...RECIPIENT_COLUMNS].map((c) => c.key);
export const LOCKED_KEYS: string[] = RECIPIENT_COLUMNS.filter((c) => c.locked).map((c) => c.key);
