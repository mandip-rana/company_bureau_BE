-- Added two columns on order_services to persist order-form mapping for every service line..

ALTER TABLE order_form
ADD COLUMN order_key VARCHAR(50),
ADD COLUMN order_value VARCHAR(100);

-- Formation Types

UPDATE order_form
SET order_key = 'formation_type',
    order_value = 'company'
WHERE name = 'Company Formation';

UPDATE order_form
SET order_key = 'formation_type',
    order_value = 'express'
WHERE name = 'Express Company Formation';

UPDATE order_form
SET order_key = 'formation_type',
    order_value = 'readymade'
WHERE name = 'Readymade Company Formation';

UPDATE order_form
SET order_key = 'formation_type',
    order_value = 'branch'
WHERE name = 'Branch Formation';

UPDATE order_form
SET order_key = 'formation_type',
    order_value = 'uk'
WHERE name = 'UK Company Formation';


-- Compliance / Formation Services

UPDATE order_form
SET order_key = 'service_type',
    order_value = 'first_annual_return_filing_aos'
WHERE name = 'First Annual Return Filing';

UPDATE order_form
SET order_key = 'service_type',
    order_value = 'full_annual_return_filing_aos'
WHERE name = 'Full Annual Return Filing';

UPDATE order_form
SET order_key = 'service_type',
    order_value = 'voluntary_strike_off_aos'
WHERE name = 'Voluntary Strike Off';

UPDATE order_form
SET order_key = 'service_type',
    order_value = 'rbo_filing_aos'
WHERE name = 'RBO Filing';

UPDATE order_form
SET order_key = 'service_type',
    order_value = 'tax_registration_aos'
WHERE name = 'Tax Registration';

UPDATE order_form
SET order_key = 'service_type',
    order_value = 'bank_account_setup_aos'
WHERE name = 'Bank Account Setup';

UPDATE order_form
SET order_key = 'service_type',
    order_value = 'section_137_bond_aos'
WHERE name = 'Section 137 Bond';

UPDATE order_form
SET order_key = 'service_type',
    order_value = 'ipn_application_aos'
WHERE name = 'IPN Application';


-- AOS Services

UPDATE order_form
SET order_key = 'service_type',
    order_value = 'named_secretary_only'
WHERE name = 'Named Secretary Only Service';

UPDATE order_form
SET order_key = 'service_type',
    order_value = 'annual_registered_office_only'
WHERE name = 'Annual Registered Office Only';

UPDATE order_form
SET order_key = 'service_type',
    order_value = 'annual_company_secretarial'
WHERE name = 'Annual Company Secretarial Service';

UPDATE order_form
SET order_key = 'service_type',
    order_value = 'ro_with_named_secretary'
WHERE name = 'Annual Registered Office with Named Secretary';

UPDATE order_form
SET order_key = 'service_type',
    order_value = 'cosec_with_named_secretary'
WHERE name = 'Annual Company Secretarial with Named Secretary';

UPDATE order_form
SET order_key = 'service_type',
    order_value = 'cosec_ro_service'
WHERE name = 'Annual Company Secretarial & RO Service';

UPDATE order_form
SET order_key = 'service_type',
    order_value = 'cosec_ro_named_secretary'
WHERE name = 'Annual Company Secretarial, RO Service & Named Secretary';


-- Optional: Shares In Trust

UPDATE order_form
SET order_key = 'service_type',
    order_value = 'shares_in_trust'
WHERE name = 'Shares in Trust';