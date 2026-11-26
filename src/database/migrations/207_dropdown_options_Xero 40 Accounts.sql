INSERT INTO public.dropdown_categories (id,"key","label",description,is_active,created_at,updated_at) VALUES
	 ('b1d5d771-6b46-45ee-b5a0-17f10d3926a5'::uuid,'xero_account_service','Xero Account Service','List of Xero Accounts of Services',true,'2026-05-26 10:44:54.100','2026-05-26 10:44:54.100');






INSERT INTO public.dropdown_options (
    id,
    category_id,
    label,
    sort_order,
    is_default,
    is_active,
    metadata,
    created_at,
    updated_at
)
SELECT
    gen_random_uuid(),
    'b1d5d771-6b46-45ee-b5a0-17f10d3926a5'::uuid,
    account_name,
    row_number() OVER (),
    false,
    true,
    NULL,
    NOW(),
    NOW()
FROM unnest(ARRAY[
    'Sale of Company Formations (Revenue)',
    'Audit - AB (Sales)',
    'Xero Subscription Recharge (Revenue)',
    'Mc Grath Seals (Revenue)',
    'McGraths Postage Recharged (Sales)',
    'Sale Co Sec Annual Corporate (Revenue)',
    'ECF / International Company Services (Sales)',
    'Sales - Type 8 (Revenue)',
    'Sales - Type 9 (Revenue)',
    'Sale Co Sec Services (Revenue)',
    'Sale Outlays (Revenue)',
    'Sale Company Formations (Sales)',
    'Sale Formations Prof. (Sales)',
    'Sale General Secretarial (Sales)',
    'Sale Registered Office (Sales)',
    'Virtual Office (Sales)',
    'Business Names (Sales)',
    'Restorations (Sales)',
    'Voluntary Strike Off (Sales)',
    'Web Design (4012) (Sales)',
    'UK Company Formation / Company Secretarial (Sales)',
    'UK Company Secretarial (Sales)',
    'Government Grants (Sales)',
    'HR Consultancy (Sales)',
    'Bond (Sales)',
    'Corporate Bank Account Assistance (Sales)',
    'Dormant Accounts (Sales)',
    'Alliance Commission (Sales)',
    'Interest Received (Sales)',
    'Courier Fees (Sales)',
    'Rent Received (Sales)',
    'Corporate Services (Revenue)',
    'Rent Receivable (Revenue)',
    'Audit - CBF (Sales)',
    'Commissions Receivable (Revenue)',
    'Tax Registration (Revenue)',
    'Fees Receivable (Revenue)',
    'Accounting & Bookkeeping (Revenue)',
    'Other Income - 81 (Revenue)',
    'Tax Consultancy (Revenue)'
]) AS account_name;