/** The core tools' last part: added one by one, some made in a loop, in the catalogue's order. */
import { z } from "zod";
import { RegisterLearningTool, UpdateLearningTool, AttachLearningTool } from "@academy/contracts";
import {
  SaveJobProfile,
  ReviseJobProfile,
  CreateJobSkill,
  AssignJobProfile,
  RecordSkillAssessment,
  WithdrawSkillAssessment,
  SkillMatrixQuery,
} from "@academy/contracts";
import { SaveBranding, SavePortalDomain } from "@academy/contracts";
import { CreateCourseOffer, SetCourseOfferStatus } from "@academy/contracts";
import { CreateWebhookRequest, UpdateWebhookRequest, IntegrationPage } from "@academy/contracts";
import { CourseOfferCheckout, RedeemVoucherRequest } from "@academy/contracts";
import type { ToolSpec } from "../tools.js";
import { empty } from "./core-fields.js";

export const coreToolsTail: ToolSpec[] = [];
const tools = coreToolsTail;

tools.push(
  {
    name: "integration_events",
    title: "Public integration events",
    description: "Read the supported public webhook catalogue.",
    permission: "manageOrg",
    method: "GET",
    path: "/v1/integrations/events",
    input: empty,
  },
  {
    name: "list_webhooks",
    title: "List webhooks",
    description: "Read organisation subscriptions without their signing secrets.",
    permission: "manageOrg",
    method: "GET",
    path: "/v1/admin/webhooks",
    input: empty,
  },
  {
    name: "create_webhook",
    title: "Create webhook",
    description: "Subscribe an HTTPS receiver; the signing secret is returned once.",
    permission: "manageOrg",
    method: "POST",
    path: "/v1/admin/webhooks",
    input: CreateWebhookRequest,
  },
  {
    name: "update_webhook",
    title: "Update webhook",
    description: "Change destination, events or pause/resume delivery.",
    permission: "manageOrg",
    method: "PATCH",
    path: "/v1/admin/webhooks/{id}",
    input: UpdateWebhookRequest.extend({ id: z.uuid() }),
  },
  {
    name: "delete_webhook",
    title: "Delete webhook",
    description: "Remove a subscription and its delivery history.",
    permission: "manageOrg",
    method: "DELETE",
    path: "/v1/admin/webhooks/{id}",
    input: z.object({ id: z.uuid() }),
  },
  {
    name: "rotate_webhook_secret",
    title: "Rotate webhook secret",
    description: "Replace the signing secret and return the new value once.",
    permission: "manageOrg",
    method: "POST",
    path: "/v1/admin/webhooks/{id}/secret",
    input: z.object({ id: z.uuid() }),
  },
  {
    name: "test_webhook",
    title: "Test webhook",
    description: "Send a test event to the configured receiver.",
    permission: "manageOrg",
    method: "POST",
    path: "/v1/admin/webhooks/{id}/test",
    input: z.object({ id: z.uuid() }),
  },
  {
    name: "webhook_deliveries",
    title: "Webhook delivery history",
    description: "Read delivery status, attempts and response codes.",
    permission: "manageOrg",
    method: "GET",
    path: "/v1/admin/webhooks/{id}/deliveries",
    input: z.object({ id: z.uuid(), status: z.enum(["pending", "delivered", "failed"]).optional() }),
    query: ["status"],
  },
  {
    name: "retry_webhook",
    title: "Replay webhook event",
    description: "Explicitly retry a delivery with its original event identifier.",
    permission: "manageOrg",
    method: "POST",
    path: "/v1/admin/webhooks/{id}/deliveries/{deliveryId}/retry",
    input: z.object({ id: z.uuid(), deliveryId: z.uuid() }),
  },
  {
    name: "list_machine_clients",
    title: "List machine clients",
    description: "Read independent organisation API identities.",
    permission: "manageOrg",
    method: "GET",
    path: "/v1/integrations/machine-clients",
    input: empty,
  },
  {
    name: "revoke_machine_client",
    title: "Revoke machine client",
    description: "Immediately revoke a client and all its access tokens.",
    permission: "manageOrg",
    method: "DELETE",
    path: "/v1/integrations/machine-clients/{id}",
    input: z.object({ id: z.uuid() }),
  },
);
for (const resource of ["people", "courses", "training-records", "certificates"])
  tools.push({
    name: "integration_read_" + resource.replaceAll("-", "_"),
    title: "Integration: " + resource,
    description: "Read an organisation-scoped cursor page of " + resource + ".",
    permission: "manageOrg",
    method: "GET",
    path: "/v1/integration-api/" + resource,
    input: IntegrationPage,
    query: ["after", "limit"],
  });

tools.push(
  {
    name: "list_course_offers",
    title: "Course bundles and subscriptions",
    description:
      "Read the organisation's course offers, eligible public courses and purchase status. Current administrator rights are required.",
    permission: "manageOrg",
    method: "GET",
    path: "/v1/admin/course-offers",
    input: empty,
  },
  {
    name: "create_course_offer",
    title: "Create a course offer",
    description:
      "Create an immutable draft offer with a one-time, monthly or yearly price. Publishing is a separate action.",
    permission: "manageOrg",
    method: "POST",
    path: "/v1/admin/course-offers",
    input: CreateCourseOffer,
  },
  {
    name: "publish_archive_course_offer",
    title: "Publish or archive a course offer",
    description: "Publish an offer for purchase or archive it. Existing purchase rights retain their agreed contents.",
    permission: "manageOrg",
    method: "PUT",
    path: "/v1/admin/course-offers/{id}/status",
    input: SetCourseOfferStatus.extend({ id: z.uuid() }),
  },
  {
    name: "my_course_offers",
    title: "My course bundles and subscriptions",
    description: "List my purchases, paid access periods, cancellation state and invoices.",
    permission: "learn",
    method: "GET",
    path: "/v1/me/course-offers",
    input: empty,
  },
  {
    name: "checkout_course_offer",
    title: "Open course offer checkout",
    description:
      "Open a hosted payment page for an offer. A returned URL does not prove payment. Does not charge a card without the buyer's checkout confirmation. waiver: true only when the person has agreed that access starts at once and the right of withdrawal ends with it; where the offer view says waiverConfirmations, waiver is the person's express consent to supply starting before the 14 days end and waiverAcknowledged: true only when they also acknowledged losing the right of withdrawal once it begins.",
    permission: "learn",
    method: "POST",
    path: "/v1/course-offers/{id}/checkout",
    input: z.object({
      id: z.uuid(),
      voucher: CourseOfferCheckout.shape.voucher,
      waiver: CourseOfferCheckout.shape.waiver,
      waiverAcknowledged: CourseOfferCheckout.shape.waiverAcknowledged,
    }),
  },
  {
    name: "redeem_course_subscription_voucher",
    title: "Enter a voucher on my course subscription",
    description:
      "Enter the organisation's voucher code on a running course subscription: it takes its discount off from the next payment on, once or for its months. One voucher per purchase.",
    permission: "learn",
    method: "POST",
    path: "/v1/me/course-offers/{id}/voucher",
    input: z.object({ id: z.uuid(), code: RedeemVoucherRequest.shape.code }),
  },
  {
    name: "cancel_course_subscription",
    title: "Cancel my course subscription",
    description: "Schedule cancellation at the end of the paid period. Use only when the buyer asks to cancel.",
    permission: "learn",
    method: "POST",
    path: "/v1/me/course-offers/{id}/cancel",
    input: z.object({ id: z.uuid() }),
  },
  {
    name: "refresh_course_purchase",
    title: "Refresh my course purchase",
    description: "Reconcile the current payment provider state for my purchase.",
    permission: "learn",
    method: "POST",
    path: "/v1/me/course-offers/{id}/refresh",
    input: z.object({ id: z.uuid() }),
  },
);
tools.push(
  {
    name: "get_portal_branding",
    title: "Portal branding",
    description: "Read the organisation's portal design and DNS/HTTPS status.",
    permission: "manageOrg",
    method: "GET",
    path: "/v1/admin/branding",
    input: empty,
  },
  {
    name: "save_portal_branding",
    title: "Save portal branding",
    description:
      "Save portal name, colours (primary; accent, menu and header, each null for the platform's own and left out to keep it), welcome and email footer; enabled controls whether the organisation design applies to its people in the portal.",
    permission: "manageOrg",
    method: "PUT",
    path: "/v1/admin/branding",
    input: SaveBranding,
  },
  {
    name: "add_portal_domain",
    title: "Add portal domain",
    description:
      "Request a custom hostname and return DNS instructions. This does not activate it without proof and HTTPS.",
    permission: "manageOrg",
    method: "PUT",
    path: "/v1/admin/branding/domain",
    input: SavePortalDomain,
  },
  {
    name: "verify_portal_domain",
    title: "Verify portal domain",
    description: "Verify the organisation's DNS proof and request automatic HTTPS provisioning.",
    permission: "manageOrg",
    method: "POST",
    path: "/v1/admin/branding/domain/verify",
    input: empty,
  },
  {
    name: "remove_portal_domain",
    title: "Remove portal domain",
    description:
      "Immediately deactivate and remove the organisation's custom domain. Use when the administrator requests removal.",
    permission: "manageOrg",
    method: "DELETE",
    path: "/v1/admin/branding/domain",
    input: empty,
  },
);
tools.push(
  {
    name: "job_profiles",
    title: "Job profiles and skills",
    description: "Read professional target profiles and my current capabilities.",
    permission: "learn",
    method: "GET",
    path: "/v1/job-profiles",
    input: empty,
  },
  {
    name: "create_job_profile",
    title: "Create job profile",
    description: "Create explicit professional skill targets on the 1–5 scale. Requires current administrator rights.",
    permission: "manageOrg",
    method: "POST",
    path: "/v1/job-profiles",
    input: SaveJobProfile,
  },
  {
    name: "revise_job_profile",
    title: "Revise or archive job profile",
    description:
      "Replace targets using the current revision. Changes affect assigned people immediately; archiving suspends targets.",
    permission: "manageOrg",
    method: "PUT",
    path: "/v1/job-profiles/{id}",
    input: ReviseJobProfile.extend({ id: z.uuid() }),
  },
  {
    name: "create_job_skill",
    title: "Create skill",
    description: "Add a reusable skill to the existing organisation skill catalogue.",
    permission: "manageOrg",
    method: "POST",
    path: "/v1/job-profiles/skills",
    input: CreateJobSkill,
  },
  {
    name: "skill_development",
    title: "Professional skill development",
    description:
      "Read my own or a currently managed person's targets, gaps and assessment history. BKT is separate learning evidence.",
    permission: "learn",
    method: "GET",
    path: "/v1/skill-development/{userId}",
    input: z.object({ userId: z.uuid() }),
  },
  {
    name: "skill_matrix",
    title: "Team skill matrix",
    description:
      "Compare only currently managed active internal people; administrators see the organisation. Paginated.",
    permission: "learn",
    method: "GET",
    path: "/v1/skill-development/matrix",
    input: SkillMatrixQuery,
    query: ["offset", "limit", "profileId", "teamId", "search"],
  },
  {
    name: "assign_job_profile",
    title: "Assign job profile",
    description:
      "Explicitly replace a managed person's profile; previousProfileId protects concurrent changes. Null removes assignment.",
    permission: "learn",
    method: "PUT",
    path: "/v1/skill-development/{userId}/profile",
    input: AssignJobProfile.extend({ userId: z.uuid() }),
  },
  {
    name: "assess_professional_skill",
    title: "Record professional assessment",
    description:
      "Current manager or administrator records a level 0–5 with rationale and optional expiry. No self-assessment. Requires latest previousId.",
    permission: "learn",
    method: "POST",
    path: "/v1/skill-development/{userId}/assessments",
    input: RecordSkillAssessment.extend({ userId: z.uuid() }),
  },
  {
    name: "withdraw_skill_assessment",
    title: "Withdraw professional assessment",
    description:
      "Current manager or administrator withdraws an assessment with a reason. Earlier scores never silently become current again.",
    permission: "learn",
    method: "POST",
    path: "/v1/skill-development/{userId}/assessments/{id}/withdraw",
    input: WithdrawSkillAssessment.extend({ userId: z.uuid(), id: z.uuid() }),
  },
);
tools.push(
  {
    name: "learning_tools",
    title: "Learning tools",
    description: "List LTI 1.3 tools and Academy platform endpoints.",
    permission: "teach",
    method: "GET",
    path: "/v1/learning-standards/tools",
    input: empty,
  },
  {
    name: "register_learning_tool",
    title: "Register learning tool",
    description: "Register an LTI tool with exact HTTPS target URLs and public RSA keys. Administrator only.",
    permission: "manageOrg",
    method: "POST",
    path: "/v1/learning-standards/tools",
    input: RegisterLearningTool,
  },
  {
    name: "update_learning_tool",
    title: "Update learning tool",
    description: "Disable or enable a tool, or rotate its public keys.",
    permission: "manageOrg",
    method: "PATCH",
    path: "/v1/learning-standards/tools/{id}",
    input: UpdateLearningTool.extend({ id: z.uuid() }),
  },
  {
    name: "attach_learning_tool",
    title: "Attach learning tool",
    description: "Configure an external learning item with an approved LTI tool, target and passing threshold.",
    permission: "teach",
    method: "PUT",
    path: "/v1/learning-objects/{id}/external/lti",
    input: AttachLearningTool.safeExtend({ id: z.uuid() }),
  },
);
