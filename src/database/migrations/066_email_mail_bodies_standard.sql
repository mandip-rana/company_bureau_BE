-- Email Mail Bodies (Standard pre-defined email body content)
-- Stores a reusable "standard" email body that FE can fetch and prefill

CREATE TABLE IF NOT EXISTS email_mail_bodies (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  key VARCHAR(64) UNIQUE NOT NULL,
  name VARCHAR(255) NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,

  -- Optional audit fields (standard seed can be created without a user).
  created_by_user_id INT REFERENCES users(id),
  updated_by_user_id INT REFERENCES users(id),

  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_mail_bodies_key_is_deleted
  ON email_mail_bodies(key)
  WHERE is_deleted = false;

-- Seed "standard" mail body if missing.
INSERT INTO email_mail_bodies (key, name, subject, body, created_by_user_id, updated_by_user_id)
SELECT
  'standard',
  'Standard Mail Body',
  'Company Bureau Company Formation & Secretarial Services for {{firstName}}',
  $$<p>Dear {{firstName}},</p>
<p>Company Bureau <a href="https://www.companyformations.ie">www.companyformations.ie</a> have been providing an excellent Company Formation and Company Secretarial Service to Ireland's Legal & Accounting Professionals since 1997. Our strong commitment to customer service combined with competitive pricing has seen us become the leading company in Ireland in this area.</p>
<p>Should you need to form a limited company for your clients in the near future, <strong>COMPANY BUREAU</strong> will be delighted to offer you professional assistance.</p>
<p>The main benefits of <strong>Company Bureau's</strong> formation service include:</p>
<p>Company registration number in 2-4 working days - Guaranteed. The fastest company formation service in Ireland.</p>
<p>Free Expert Company Secretarial Advice</p>
<p>Full Corporate Package including company seal, first board minutes, share certificates & completed register</p>
<p>30 days credit on our professional services</p>
<p>Online ordering facility when you request access to our Professional Advisor Portal</p>
<p>We are pleased to offer you preferential rates on all of our services. Formations range from &euro;185 including VAT for a Digital Formation Package up to &euro;249 for a Physical Formations Package with bound paper copies of company paperwork with a company seal &amp; RBO filing.</p>
<p>Please see attached our Company Formation Order Form (LTD) for next time you need a company, as well as our professional brochure and new client application form.</p>
<p>Company Bureau also offers a comprehensive range of Company Secretarial Services at very competitive rates including Voluntary Strike-Offs (only &euro;299+VAT), Share Transfers, Company Restorations, District Court Applications and Amendments to the Memorandum &amp; Articles of Association/Constitution.</p>
<p>For a competitive quotation, or to check the availability of a company name please don't hesitate to contact me directly on (01) 6461625 or e-mail me at gary@companybureau.ie / glen@companybureau.ie</p>$$,
  NULL,
  NULL
WHERE NOT EXISTS (
  SELECT 1
  FROM email_mail_bodies
  WHERE key = 'standard'
);

