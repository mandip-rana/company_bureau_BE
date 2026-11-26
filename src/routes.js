const express = require('express');
const { health } = require('./infrastructure/health/health.controller');
const authRoutes = require('./modules/auth/auth.routes');
const outlookOAuthRoutes = require('./modules/email/outlook.routes');
const outlookRoutes = require('./integrations/outlook/outlook.routes');
const amlRoutes = require('./integrations/aml/aml.routes');
const leadsRoutes = require('./modules/leads/leads.routes');
const uploadsRoutes = require('./modules/uploads/uploads.routes');
const orderFormRoutes = require('./modules/order-form/order-form.routes');
const threadsRoutes = require('./modules/threads/threads.routes');
const notesRoutes = require('./modules/notes/notes.routes');
const emailRoutes = require('./modules/email/email.routes');
const usersRoutes = require('./modules/users/users.routes');
const departmentsRoutes = require('./modules/departments/departments.routes');
const activitiesRoutes = require('./modules/activities/activities.routes');
const tasksRoutes = require('./modules/tasks/tasks.routes');
const notificationsRoutes = require('./modules/notifications/notifications.routes');
const dashboardRoutes = require('./modules/dashboard/dashboard.routes');
const servicesRoutes = require('./modules/services/services.routes');
const xeroRoutes = require('./integrations/xero/xero.routes');
const croRoutes = require('./integrations/cro/cro.routes');
const docusignRoutes = require('./integrations/docusign/docusign.routes');
const search4lessRoutes = require('./integrations/search4less/search4less.routes');
const telephonyRoutes = require('./integrations/telephony/telephony.routes');
const diligentRoutes = require('./integrations/diligent/diligent.routes');
const mailchimpRoutes = require('./integrations/mailchimp/mailchimp.routes');
const dropdownRoutes = require('./modules/dropdowns/dropdown.routes');
const settingsRoutes = require('./modules/settings/settings.routes');
const emailTemplatesRoutes = require('./modules/email-templates/email-templates.routes');
const emailCampaignsRoutes = require('./modules/email-campaigns/email-campaigns.routes');
const emailMailBodiesRoutes = require('./modules/email-mail-bodies/email-mail-bodies.routes');
const orderFormRequestRoutes = require('./modules/order-form-requests/order-form-request.routes');
const clientsRoutes = require('./modules/clients/client.routes');
const recurringServicesRoutes = require('./modules/recurring-services/recurring-services.routes');
const servicePortfoliosRoutes = require('./modules/service-portfolios/service-portfolios.routes');
const callsRoutes = require('./modules/calls/calls.routes');
const ordersRoutes = require('./modules/orders/order.routes');
const documentTemplatesRoutes = require('./modules/document-generation/document-templates.routes');
const generatedDocumentsRoutes = require('./modules/document-generation/generated-documents.routes');
const permissionsRoutes = require('./modules/permissions/permissions.routes');
const shelfDirectorsRoutes = require('./modules/shelf-directors/shelf-director.routes');
const readymadeCompaniesRoutes = require('./modules/readymade-companies/readymade-company.routes');
const assignmentRuleRoutes = require('./modules/assignment-rules/assignment-rule.routes');
const catalogServicesRoutes = require('./modules/catalog-services/catalog-services.routes');
const observabilityRoutes = require('./modules/observability/observability.routes');
const commissionRoutes = require('./modules/commission/commission.routes');
const paPortalRoutes = require('./modules/pa-portal/pa-portal.routes');

const router = express.Router();

// Health (no auth)
router.get('/health', health);

// BullMQ dashboard (Bull Board) — BULL_BOARD_ENABLED=true; see infrastructure/bull-board/bull-board.router.js
if (String(process.env.BULL_BOARD_ENABLED || '').toLowerCase() === 'true') {
  try {
    const {
      getBullBoardRouter,
      BULL_BOARD_MOUNT_PATH,
    } = require('./infrastructure/bull-board/bull-board.router');
    const bullBoardRouter = getBullBoardRouter();
    if (bullBoardRouter) {
      router.use(BULL_BOARD_MOUNT_PATH, bullBoardRouter);
    }
  } catch (e) {
    const logger = require('./infrastructure/logger/logger');
    logger.error('Bull Board route registration failed', { message: e.message });
  }
}

// Auth (dev token – no auth)
router.use('/auth', authRoutes);

// Integrations (outlook: OAuth connect/callback first, then legacy health/emails)

router.use('/outlook', outlookRoutes);
router.use('/aml', amlRoutes);

// Modules
router.use('/leads', leadsRoutes);
router.use('/order-forms', orderFormRoutes);
router.use('/order-form-requests', orderFormRequestRoutes);
router.use('/users', usersRoutes);
router.use('/emails', emailRoutes);
router.use('/uploads', uploadsRoutes);
router.use('/threads', threadsRoutes);
router.use('/notes', notesRoutes);
router.use('/outlook-mail', outlookOAuthRoutes);
router.use('/permissions', permissionsRoutes);
router.use('/recurring-services', recurringServicesRoutes);
router.use('/service-portfolios', servicePortfoliosRoutes);
router.use('/clients', clientsRoutes);
router.use('/pa-portal', paPortalRoutes);
router.use('/calls', callsRoutes);
router.use('/orders', ordersRoutes);
router.use('/templates', documentTemplatesRoutes);
router.use('/documents', generatedDocumentsRoutes);
router.use('/departments', departmentsRoutes);
router.use('/activities', activitiesRoutes);
router.use('/tasks', tasksRoutes);
router.use('/notifications', notificationsRoutes);
router.use('/dropdowns', dropdownRoutes);
router.use('/email-mail-bodies', emailMailBodiesRoutes);
router.use('/services', servicesRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/settings', settingsRoutes);
router.use('/email-templates', emailTemplatesRoutes);
router.use('/email-campaigns', emailCampaignsRoutes);
router.use('/shelf-directors', shelfDirectorsRoutes);
router.use('/readymade-companies', readymadeCompaniesRoutes);
router.use('/assignment-rules', assignmentRuleRoutes);
router.use('/catalog-services', catalogServicesRoutes);
router.use('/observability', observabilityRoutes);
router.use('/commission', commissionRoutes);

// Integrations
router.use('/xero', xeroRoutes);
router.use('/cro', croRoutes);
router.use('/docusign', docusignRoutes);
router.use('/search4less', search4lessRoutes);
router.use('/telephony', telephonyRoutes);
router.use('/diligent', diligentRoutes);
router.use('/mailchimp', mailchimpRoutes);

module.exports = router;
