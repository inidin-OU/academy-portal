# MCP tools

Generated from `apps/api/src/modules/mcp/tools*.ts` (ADR 0175); do not edit by hand. Regenerate with `corepack pnpm --filter @academy/api mcp:tools-doc`.

1062 tools. `tools/list` shows the toolsets of the person's roles; `search_tools` and `call_tool` reach the rest; tokens that may write also get `create_upload_link` and `finish_upload` for files over about 4 MB (ADR 0504). ✱ = asks for `confirm` (cannot be undone, or costs money or AI budget). Scope: what an agent signed in with OAuth must have been allowed (ADR 0341; `mcp` allows every tool). ★ = stable: kept to the v1 promise (ADR 0347, [contract](integrations/mcp-stable-v1.json)).

## learn (314)

Learning: my courses, plan, companion, Pro, lab, progress, certificates.

| Tool | What it does | Who | Scope |
|---|---|---|---|
| `add_companion_memory` | Tell the companion something | learn | `learn:write` |
| `add_course_features` ✱ | Add features to my own course | learn | `purchase` |
| `add_my_language` | Add a language to learn | learn | `learn:write` |
| `add_note` ★ | Add a note to a lesson | learn | `learn:write` |
| `add_pro_card` | Add a flashcard | learn | `learn:write` |
| `add_pro_goal` | Add a learning goal | learn | `learn:write` |
| `add_pro_study_block` | Add a weekly study block | learn | `learn:write` |
| `add_to_learning_path` | Add a course to my path | learn | `learn:write` |
| `answer_diagnostic` | Answer a placement question | learn | `learn:write` |
| `answer_practice_questions` | Answer practice questions | learn | `learn:write` |
| `answer_video_checkpoint` | Answer a question in a video | learn | `learn:write` |
| `ask_live_question` | Ask a question in a live session | learn | `learn:write` |
| `ask_trainer` | Ask the trainers about a lesson | learn | `learn:write` |
| `assess_professional_skill` | Record professional assessment | learn | `learn:write` |
| `assign_job_profile` | Assign job profile | learn | `learn:write` |
| `badge_achievement` | A course's badge | learn | `learn:read` |
| `badge_credential` | A badge credential | learn | `learn:read` |
| `badge_issuer` | A badge issuer | learn | `learn:read` |
| `book_course_on_invoice` ✱ | Book a course on invoice | learn | `purchase` |
| `book_lesson_session` | Choose a lesson date | learn | `learn:write` |
| `book_live_session_on_invoice` ✱ | Book a live session on invoice | learn | `purchase` |
| `breakout_board` | A breakout room's whiteboard | learn | `learn:read` |
| `build_organisation_lab_environment` | Build a lab environment again | teach | `mcp` |
| `buy_course` ✱ | Buy a course | learn | `purchase` |
| `buy_live_session` ✱ | Buy a place in a live session | learn | `purchase` |
| `can_request_courses` | Can I have courses made | learn | `purchase` |
| `cancel_course_request` ✱ | Cancel a course being made for me | learn | `purchase` |
| `cancel_course_subscription` | Cancel my course subscription | learn | `purchase` |
| `certificate_pdf` | A certificate as PDF | learn | `learn:read` |
| `change_draft_sender` | Change a draft's sender | learn | `learn:write` |
| `check_lab_milestone` | Check a lab milestone | learn | `learn:write` |
| `checkout_course_offer` | Open course offer checkout | learn | `purchase` |
| `choose_way` | Choose a way at a choice | learn | `learn:write` |
| `commit_to_git_repo` | Commit files to a repository | learn | `learn:write` |
| `companion_career` | My career target | learn | `learn:read` |
| `companion_conversations` | My companion conversations | learn | `learn:read` |
| `companion_forget_everything` ✱ | Make the companion forget everything | learn | `learn:write` |
| `companion_memory` | What the companion remembers | learn | `learn:read` |
| `companion_notices` | Companion notices | learn | `learn:read` |
| `companion_path` | My learning path | learn | `learn:read` |
| `companion_settings` | Companion settings | learn | `learn:write` |
| `confirm_policy` | Confirm a policy | learn | `learn:write` |
| `course_access_state` | Can I open a course | learn | `learn:read` |
| `course_billing_portal` | Manage a course subscription's billing | learn | `purchase` |
| `course_files` | A course's files | learn | `learn:read` |
| `course_kit` | A course's material kit and packages | learn | `learn:read` |
| `course_material` | A course's material kit | learn | `learn:read` |
| `course_order_offer` | Ordering a course of my own | learn | `purchase` |
| `create_git_branch` | Create a branch | learn | `learn:write` |
| `create_git_repo` | Create a Git repository | learn | `learn:write` |
| `create_lab_project` | Create a lab project | learn | `learn:write` |
| `create_my_calendar_feed` | Create my calendar feed | learn | `learn:write` |
| `create_organisation_lab_environment` | Compose a lab environment | teach | `mcp` |
| `create_pro_deck` | Create a flashcard deck | learn | `learn:write` |
| `create_report_definition` | Save a report | learn | `mcp` |
| `create_report_subscription` | Subscribe to a training report | learn | `mcp` |
| `credit_external_training` | Credit approved evidence | learn | `learn:write` |
| `data_for_organisation` | What an organisation receives | learn | `learn:read` |
| `delete_companion_conversation` | Delete a companion conversation | learn | `learn:write` |
| `delete_companion_memory` | Delete a memory | learn | `learn:write` |
| `delete_companion_wish` | Delete a learning wish | learn | `learn:write` |
| `delete_git_branch` | Delete a branch | learn | `learn:write` |
| `delete_git_repo` | Delete a Git repository | learn | `learn:write` |
| `delete_group_document` ✱ | Delete a shared document | learn | `learn:write` |
| `delete_lab_project` ✱ | Delete a lab project | learn | `learn:write` |
| `delete_live_session_file` ✱ | Remove a file from a live session | learn | `learn:write` |
| `delete_my_address` ✱ | Delete my postal address | learn | `learn:write` |
| `delete_my_calendar_feed` | Delete my calendar feed | learn | `learn:write` |
| `delete_note` ✱ | Delete a note | learn | `learn:write` |
| `delete_pro_card` | Delete a flashcard | learn | `learn:write` |
| `delete_pro_deck` ✱ | Delete a flashcard deck | learn | `learn:write` |
| `delete_pro_document` ✱ | Delete a document | learn | `learn:write` |
| `delete_pro_goal` | Delete a learning goal | learn | `learn:write` |
| `delete_pro_study_block` | Delete a study block | learn | `learn:write` |
| `delete_report_definition` ✱ | Delete a saved report | learn | `mcp` |
| `delete_report_subscription` | Delete my report subscription | learn | `mcp` |
| `diagram_file` | Download a diagram's file | learn | `learn:read` |
| `edit_note` | Edit a note | learn | `learn:write` |
| `export_report_csv` | Export a report as CSV | learn | `mcp` |
| `export_training_report_csv` | Export a training report as CSV | learn | `mcp` |
| `external_training_file` | Download training evidence | learn | `learn:read` |
| `external_training_options` | External training scope | learn | `learn:read` |
| `fetch_lab_session_git` | Bring the repository into the session | learn | `learn:write` |
| `generate_pro_cards` | Make flashcards from a text | learn | `learn:write` |
| `get_attendance_history` | Read attendance history | learn | `learn:read` |
| `get_certificate` | A training certificate | learn | `learn:read` |
| `get_companion_conversation` | A companion conversation | learn | `learn:read` |
| `get_course` ★ | Get a course | learn | `learn:read` |
| `get_course_package` ★ | A course for offline use | learn | `learn:read` |
| `get_diagram` | A diagram | learn | `learn:read` |
| `get_external_training` | External training history | learn | `learn:read` |
| `get_group_document` | A group document | learn | `learn:read` |
| `get_lab_project` | A lab project | learn | `learn:read` |
| `get_lab_project_version` | A saved version | learn | `learn:read` |
| `get_lab_run` | A lab run | learn | `learn:read` |
| `get_live_session` | Get a live session | learn | `learn:read` |
| `get_my_class` | One of my classes | learn | `learn:read` |
| `get_presentation` | A presentation | learn | `learn:read` |
| `get_program` | A programme | learn | `learn:read` |
| `get_session_attendance` | Read session attendance | learn | `learn:read` |
| `get_video` | Get a video | learn | `learn:read` |
| `get_whiteboard` | A whiteboard | learn | `learn:read` |
| `git_repo_commit` | A commit and its changes | learn | `learn:read` |
| `git_repo_commits` | History of a repository | learn | `learn:read` |
| `git_repo_file` | A file of a repository | learn | `learn:read` |
| `git_repo_refs` | Branches and tags of a repository | learn | `learn:read` |
| `git_repo_tree` | A folder of a repository | learn | `learn:read` |
| `git_repos` | Your Git repositories | learn | `learn:read` |
| `hand_in_lab_task` | Hand in a lab task | learn | `learn:write` |
| `job_profiles` | Job profiles and skills | learn | `learn:read` |
| `join_class` | Join a class | learn | `learn:write` |
| `join_free_course` | Join a free catalog course | learn | `learn:write` |
| `join_live_waitlist` | Join a session waitlist | learn | `learn:write` |
| `lab_environment_options` | Building blocks for lab environments | teach | `mcp` |
| `lab_environment_templates` | Lab environments for projects | learn | `learn:read` |
| `lab_milestone_checks` | A milestone's checks | learn | `learn:read` |
| `lab_milestones` | A lab project's milestones | learn | `learn:read` |
| `lab_model_calls` | A lab project's AI log | learn | `learn:read` |
| `lab_project_runs` | Runs of a lab project | learn | `learn:read` |
| `lab_project_versions` | Saved versions | learn | `learn:read` |
| `lab_runtime` | Lab languages | learn | `learn:read` |
| `lab_session` | A lab project's session | learn | `learn:read` |
| `lab_workplace_history` | A learner's workplace check history | learn | `learn:read` |
| `learning_records` | Learning records (xAPI) | learn | `learn:read` |
| `leave_live_waitlist` | Release a waitlist place | learn | `learn:write` |
| `legal_text` | A legal text | learn | `learn:read` |
| `legal_texts` | Legal texts | learn | `learn:read` |
| `lesson_content_formats` | Lesson content formats | teach | `learn:read` |
| `link_lab_git` | Link a lab project to a repository | learn | `learn:write` |
| `list_courses` | List courses | learn | `learn:read` |
| `list_external_trainings` | External training evidence | learn | `learn:read` |
| `list_lesson_sessions` | List lesson dates | learn | `learn:read` |
| `list_live_sessions` | List live sessions | learn | `learn:read` |
| `list_my_live_waitlists` | Read my waitlists | learn | `learn:read` |
| `list_report_definitions` | Saved reports | learn | `mcp` |
| `list_report_subscriptions` | My report subscriptions | learn | `mcp` |
| `list_topics` | List topics | learn | `learn:read` |
| `live_session_attendance_csv` | Attendance sheet as CSV | learn | `learn:read` |
| `live_session_recording` | A live session's recording | learn | `learn:read` |
| `live_session_transcript` | A live session's transcript | learn | `learn:read` |
| `live_session_waitlist` | A live session's waiting list | learn | `learn:read` |
| `live_stage_content` | What is on the stage | learn | `learn:read` |
| `live_tutor_state` | A course's live tutor | learn | `learn:read` |
| `make_practice_questions` | Practice questions for a course | learn | `learn:write` |
| `mark_notifications_read` | Mark notifications read | learn | `learn:write` |
| `merge_git_branches` | Merge into a branch | learn | `learn:write` |
| `my_address` | My postal address | learn | `learn:read` |
| `my_agent_rule` | My organisation's rule for AI agents | learn | `learn:read` |
| `my_assignment_submissions` | My submissions to an assignment | learn | `learn:read` |
| `my_attendance` | My attendance | learn | `learn:read` |
| `my_badges` | My badges | learn | `learn:read` |
| `my_branding` | My organisation's look | learn | `learn:read` |
| `my_calendar` ★ | My calendar | learn | `learn:read` |
| `my_class_lab_tasks` | Lab tasks of my class | learn | `learn:read` |
| `my_classes` | My classes | learn | `learn:read` |
| `my_course_audio` | Listen to my course | learn | `learn:read` |
| `my_course_features` | Features of my own course | learn | `purchase` |
| `my_course_notes` | My notes in a course | learn | `learn:read` |
| `my_course_offers` | My course bundles and subscriptions | learn | `purchase` |
| `my_course_orders` | My course orders | learn | `purchase` |
| `my_course_path` | My path through a course | learn | `learn:read` |
| `my_course_progress` ★ | My progress in a course | learn | `learn:read` |
| `my_course_rating` | My rating of a course | learn | `learn:read` |
| `my_course_requests` | Courses being made for me | learn | `purchase` |
| `my_courses` ★ | My courses | learn | `learn:read` |
| `my_data_export` | Export my data | learn | `learn:read` |
| `my_delivery` | Where my notices go | learn | `learn:read` |
| `my_downloads` | My downloads | learn | `learn:read` |
| `my_evaluations` | My evaluation invitations | learn | `learn:read` |
| `my_features` | What I may use | learn | `learn:read` |
| `my_lab_lesson_runs` | My runs in a lab lesson | learn | `learn:read` |
| `my_lab_projects` | My lab projects | learn | `learn:read` |
| `my_lab_task` | My lab task | learn | `learn:read` |
| `my_language_progress` | My progress in a language | learn | `learn:read` |
| `my_languages` | My languages | learn | `learn:read` |
| `my_learning` | My learning across organisations | learn | `learn:read` |
| `my_live_notes` | My notes in a live session | learn | `learn:read` |
| `my_live_registration` | Am I registered | learn | `learn:read` |
| `my_management` | Whom I manage | learn | `learn:read` |
| `my_mastery` | My topic mastery | learn | `learn:read` |
| `my_notes` ★ | My notes | learn | `learn:read` |
| `my_notification_settings` | Which notifications come by email | learn | `learn:read` |
| `my_notifications` | My notifications | learn | `learn:read` |
| `my_onboarding` | My onboarding | learn | `learn:read` |
| `my_organisations` | My organisations | learn | `learn:read` |
| `my_owned_courses` | Courses made for me | learn | `learn:read` |
| `my_plan` ★ | My learning plan for today | learn | `learn:read` |
| `my_policy_confirmations` | My confirmations of a policy | learn | `learn:read` |
| `my_program_progress` | My progress in a programme | learn | `learn:read` |
| `my_public_profile` | My public profile settings | learn | `learn:read` |
| `my_purchase_document` | A purchase document | learn | `purchase` |
| `my_purchases` | My purchases | learn | `purchase` |
| `my_scorm_attempts` | My attempts at a SCORM item | learn | `learn:read` |
| `my_session` ★ | My session | learn | `learn:read` |
| `my_team` | My team | learn | `mcp` |
| `my_trainings` | My mandatory trainings | learn | `learn:read` |
| `my_voice` | My read-aloud voice | learn | `learn:read` |
| `my_vouchers` | My vouchers | learn | `purchase` |
| `new_organisation_lab_environment_version` | Change a lab environment | teach | `mcp` |
| `open_classes` | Classes I can join | learn | `learn:read` |
| `open_my_lab_task_copy` | Get my copy of a lab task | learn | `learn:write` |
| `order_course` ✱ | Order a course for a wish | learn | `purchase` |
| `organisation_lab_environment` | A lab environment | teach | `mcp` |
| `organisation_lab_environments` | The organisation's lab environments | teach | `mcp` |
| `organisation_legal_text` | An organisation's legal text | learn | `learn:read` |
| `owned_course_download` | Download my own course | learn | `learn:read` |
| `payment_options` | How I can pay | learn | `purchase` |
| `plan_path_in_planner` | Put my path into my study plan | learn | `learn:write` |
| `platform_pricing` | Platform prices | learn | `purchase` |
| `premium_billing_portal` | Manage my Pro billing | learn | `purchase` |
| `premium_cancel` | Cancel Pro | learn | `purchase` |
| `premium_checkout` | Subscribe to Pro | learn | `purchase` |
| `premium_refresh` | Refresh my Pro status | learn | `purchase` |
| `premium_resume` | Keep Pro after all | learn | `purchase` |
| `premium_status` | My Pro subscription | learn | `purchase` |
| `presentation_presenter_state` | A presentation's avatar presenter | learn | `learn:read` |
| `presented_diagram_file` | Download a file of the presented diagram | learn | `learn:read` |
| `preview_git_merge` | Preview a merge | learn | `learn:write` |
| `preview_lab_environment` | Preview a lab environment | teach | `mcp` |
| `pro_deck_cards` | Cards of a deck | learn | `learn:read` |
| `pro_deck_export` | A flashcard deck for Anki | learn | `learn:read` |
| `pro_decks` | My flashcard decks | learn | `learn:read` |
| `pro_documents` | My documents | learn | `learn:read` |
| `pro_insights` | My learning insights | learn | `learn:read` |
| `pro_planner` | My study plan | learn | `learn:read` |
| `pro_planner_calendar` | My study plan as calendar file | learn | `learn:read` |
| `pro_review_queue` | Cards due for review | learn | `learn:read` |
| `pro_status` | Pro functions | learn | `learn:read` |
| `public_catalog` | Public catalog | learn | `learn:read` |
| `raise_hand` | Raise or lower my hand | learn | `learn:write` |
| `rate_companion_answer` | Rate a companion answer | learn | `learn:write` |
| `rate_course` | Rate a course | learn | `learn:write` |
| `redeem_course_subscription_voucher` | Enter a voucher on my course subscription | learn | `purchase` |
| `redeem_points_voucher` ✱ | Redeem a voucher of course points | learn | `purchase` |
| `redeem_premium_voucher` | Enter a voucher on my Pro | learn | `purchase` |
| `refresh_course_purchase` | Refresh my course purchase | learn | `purchase` |
| `register_for_live_session` ★ | Register for a live session | learn | `learn:write` |
| `remind_team_person` | Remind a team member | learn | `mcp` |
| `remove_from_learning_path` | Remove a path step | learn | `learn:write` |
| `remove_my_language` | Stop learning a language | learn | `learn:write` |
| `remove_my_photo` | Remove my profile photo | learn | `learn:write` |
| `rename_group_document` | Rename a shared document | learn | `learn:write` |
| `report_options` | Report builder options | learn | `mcp` |
| `report_wish_demand` | Tell my organisation about a wish | learn | `learn:write` |
| `request_course` ✱ | Have a course made for me | learn | `purchase` |
| `restore_lab_milestone` ✱ | Go back to a lab milestone | learn | `learn:write` |
| `restore_lab_project_version` | Restore a version | learn | `learn:write` |
| `review_external_training` | Review external training | learn | `learn:write` |
| `review_pro_card` | Record a card review | learn | `learn:write` |
| `run_group_code` | Run a shared code document | learn | `learn:write` |
| `run_lab_action` | Run a lab action | learn | `learn:write` |
| `run_lab_lesson` | Run code in a lab lesson | learn | `learn:write` |
| `run_lab_project` | Run a lab project | learn | `learn:write` |
| `run_report` | Run a report | learn | `mcp` |
| `save_breakout_board` | Save a breakout room's whiteboard | learn | `learn:write` |
| `save_lab_project_version` | Save a version | learn | `learn:write` |
| `save_my_live_notes` | Save my notes in a live session | learn | `learn:write` |
| `search_transcripts` | Search video transcripts | learn | `learn:read` |
| `send_live_chat` | Write in a live session's chat | learn | `learn:write` |
| `set_career_target` | Set my career target | learn | `learn:write` |
| `set_contact_consent` | Allow an organisation to contact me | learn | `learn:write` |
| `set_lab_milestones` | Set a lab project's milestones | learn | `learn:write` |
| `set_my_address` | Save my postal address | learn | `learn:write` |
| `set_my_caption_language` | Choose my caption language | learn | `learn:write` |
| `set_my_delivery` | Choose where my notices go | learn | `learn:write` |
| `set_my_notification_settings` | Switch notification emails | learn | `learn:write` |
| `set_my_voice` | Choose my read-aloud voice | learn | `learn:write` |
| `set_pro_deck_language` | A deck's language | learn | `learn:write` |
| `set_pro_insights_email` | Monthly insights email | learn | `learn:write` |
| `share_lab_project` | Share a lab project | learn | `learn:write` |
| `share_live_session_file` | Share a file in a live session | learn | `learn:write` |
| `share_owned_course` ✱ | Give my course to my organisation | learn | `learn:write` |
| `skill_development` | Professional skill development | learn | `learn:read` |
| `skill_matrix` | Team skill matrix | learn | `learn:read` |
| `source_code` | Source code | learn | `learn:read` |
| `start_companion_conversation` | Start a companion conversation | learn | `learn:write` |
| `start_course_placement` | Start a course's entry check | learn | `learn:write` |
| `start_lab_session` | Start a lab session | learn | `learn:write` |
| `start_quiz_attempt` | Start a quiz attempt | learn | `learn:write` |
| `stop_lab_session` | Stop a lab session | learn | `learn:write` |
| `submit_assignment` | Hand in an assignment | learn | `learn:write` |
| `submit_evaluation` ✱ | Submit anonymous evaluation | learn | `learn:write` |
| `submit_quiz_attempt` | Hand in quiz answers | learn | `learn:write` |
| `sync_lab_session` | Save a lab session's files | learn | `learn:write` |
| `sync_lab_session_git` | Take a session's pushes into the repository | learn | `learn:write` |
| `test_lab_environment` | Test a lab environment | teach | `mcp` |
| `training_report` | Run training report | learn | `mcp` |
| `training_report_options` | Training report filters | learn | `mcp` |
| `unregister_from_live_session` ★ | Cancel my registration | learn | `learn:write` |
| `unshare_lab_project` | Stop sharing a lab project | learn | `learn:write` |
| `update_companion_memory` | Change a memory | learn | `learn:write` |
| `update_companion_notice` | Mark a notice | learn | `learn:write` |
| `update_course_kit_package` | Update a course kit package | learn | `learn:write` |
| `update_lab_project` | Save a lab project | learn | `learn:write` |
| `update_lesson_progress` ★ | Update my progress in a lesson | learn | `learn:write` |
| `update_my_language` | Change a language I learn | learn | `learn:write` |
| `update_my_onboarding` | Update my onboarding | learn | `learn:write` |
| `update_my_profile` | Update my profile | learn | `learn:write` |
| `update_my_public_profile` | Update my public profile | learn | `learn:write` |
| `update_organisation_lab_environment` | Rename a lab environment | teach | `mcp` |
| `update_pro_card` | Edit a flashcard | learn | `learn:write` |
| `update_pro_goal` | Update a learning goal | learn | `learn:write` |
| `update_report_definition` | Change a saved report | learn | `mcp` |
| `update_report_subscription` | Update my report subscription | learn | `mcp` |
| `upload_assignment_file` ✱ | Upload a file for my assignment | learn | `learn:write` |
| `upload_my_photo` | Upload my profile photo | learn | `learn:write` |
| `upload_pro_document` | Add a document to my Pro library | learn | `learn:write` |
| `upvote_live_question` | Upvote a question | learn | `learn:write` |
| `verify_badge` | Verify a badge | learn | `learn:write` |
| `voice_sample` ✱ | Hear a read-aloud voice | learn | `learn:write` |
| `vote_in_poll` | Vote in a live poll | learn | `learn:write` |
| `who_read_my_address` | Who read my address | learn | `learn:read` |
| `whoami` ★ | Who am I | learn | `learn:read` |
| `withdraw_skill_assessment` | Withdraw professional assessment | learn | `learn:write` |

## teach (267)

Teaching: courses, lessons, classes, programmes, exams, presentations, videos, live sessions.

| Tool | What it does | Who | Scope |
|---|---|---|---|
| `add_branch_point` | Add a deep dive or a choice | teach | `mcp` |
| `add_class_members` | Add people to a class | teach | `mcp` |
| `add_lesson` | Add a lesson | teach | `mcp` |
| `add_live_session_material` | Add content to a live session | teach | `mcp` |
| `add_module` | Add a module | teach | `mcp` |
| `add_way` | Add a way to a choice | teach | `mcp` |
| `ai_video_agent_styles` | Video Agent styles | teach | `mcp` |
| `ai_video_brand_kits` | AI video brand kits | teach | `mcp` |
| `ai_video_credits` | AI video credits left | teach | `mcp` |
| `ai_video_providers` | AI video providers | teach | `mcp` |
| `ai_video_templates` | AI video templates | teach | `mcp` |
| `ai_video_translation_languages` | Video translation languages | teach | `mcp` |
| `ai_video_voices` | AI video voices | teach | `mcp` |
| `allow_to_speak` | Allow someone to speak | teach, mentor, manageOrg | `mcp` |
| `answer_question` | Answer or dismiss a question | teach | `mcp` |
| `apply_course_design_to_presentations` | Put presentations under a course's design | teach | `mcp` |
| `apply_lesson_revision` | Apply a drafted lesson revision | teach | `mcp` |
| `approve_topic_kit_project` ✱ | Approve a project template | teach | `mcp` |
| `approve_topic_kit_step` ✱ | Release a run's step | teach | `mcp` |
| `approve_topic_kit_version` ✱ | Approve a block version | teach | `mcp` |
| `archive_course` | Archive a course | teach, manageOrg | `mcp` |
| `archive_topic_kit` ✱ | Archive a topic kit or bring it back | teach | `mcp` |
| `ask_slide_assistant` ✱ | Ask the slide assistant | teach | `mcp` |
| `assign_course` | Assign a course | teach | `mcp` |
| `attach_learning_tool` | Attach learning tool | teach | `mcp` |
| `block_topic_kit_version` ✱ | Block a block version | teach | `mcp` |
| `cancel_class_workplace_event` | Cancel a waiting class event | teach | `mcp` |
| `cancel_live_session` ✱ | Cancel a live session | teach, mentor, manageOrg | `mcp` |
| `cancel_team_course_order` ✱ | Cancel a course ordered for teams | teach | `mcp` |
| `cancel_topic_kit_job` ✱ | Stop a run | teach | `mcp` |
| `certificate_templates` | Certificate templates | teach | `mcp` |
| `check_class_workplace` | Check a class's workplace lab now | teach | `mcp` |
| `check_class_workplace_learner` | Check one learner's workplace lab now | teach | `mcp` |
| `class_branches` | Deep dives and ways of a class's course | teach | `mcp` |
| `class_lab_settings` | Lab time of a class | teach | `mcp` |
| `class_lab_tasks` | Lab tasks of a class | teach | `mcp` |
| `class_progress` | Class progress | teach | `mcp` |
| `class_workplace` | A class's workplace lab | teach | `mcp` |
| `class_workplace_events` | Manual events of a class's workplace lab | teach | `mcp` |
| `clear_stage` | Clear the stage | teach, mentor, manageOrg | `mcp` |
| `close_breakout_rooms` | Close breakout rooms | teach | `mcp` |
| `close_evaluation_round` ✱ | Close evaluation round | teach, manageOrg | `mcp` |
| `close_poll` | Close a poll | teach | `mcp` |
| `comment_lab_submission` | Comment on a line of a submission | teach | `mcp` |
| `compose_topic_kit_course` | Compose a course from a project template | teach | `mcp` |
| `confirm_lesson_current` | Mark a lesson up to date | teach | `mcp` |
| `confirm_session_attendance` | Confirm session attendance | teach | `mcp` |
| `convert_module` | Move a module on or off the main path | teach | `mcp` |
| `copy_way` | Copy a deep dive into another course | teach | `mcp` |
| `course_analytics` | Course analytics | teach | `mcp` |
| `course_audio_versions` | Audio versions of a course | teach | `mcp` |
| `course_downloads` | Downloads of a course | teach | `mcp` |
| `course_from_topic_kit` ✱ | Make a draft course from a topic kit | teach | `mcp` |
| `course_kit_export` | A course's packing or shipping list as CSV | teach | `mcp` |
| `course_policy_confirmations` | Who confirmed a course's policies | teach | `mcp` |
| `course_presentations_design` | A course's presentations against its design | teach | `mcp` |
| `course_ratings` | Ratings of a course | teach, manageOrg | `mcp` |
| `course_removal` | What deleting a course means | teach, manageOrg | `mcp` |
| `course_sources` | Where a course's lessons came from | teach | `mcp` |
| `course_versions` | Versions of a course | teach | `mcp` |
| `create_ai_video` ✱ | Make an AI avatar video | teach | `mcp` |
| `create_class` | Create a class | teach | `mcp` |
| `create_course` | Create a course | teach | `mcp` |
| `create_diagram` | Create a diagram | teach | `mcp` |
| `create_evaluation_form` | Create questionnaire | teach, manageOrg | `mcp` |
| `create_lab_task` | Set a lab task | teach | `mcp` |
| `create_live_resource` | Create a live resource | manageOrg | `mcp` |
| `create_poll` | Create a poll | teach | `mcp` |
| `create_presentation` | Create a presentation | teach | `mcp` |
| `create_program` | Create a programme | teach | `mcp` |
| `create_question_bank` | Create a question bank | teach | `mcp` |
| `create_slide_design` | Create an organisation slide design | manageOrg | `mcp` |
| `create_topic_kit` | Create a topic kit | teach | `mcp` |
| `create_topic_kit_version` | Write a draft version of a block | teach | `mcp` |
| `create_video` | Create a video lesson slot | teach | `mcp` |
| `create_whiteboard` | Create a whiteboard | teach | `mcp` |
| `deactivate_course` | Deactivate (pause) a course | teach, manageOrg | `mcp` |
| `delete_branch_point` ✱ | Delete a deep dive or a choice | teach | `mcp` |
| `delete_certificate_template` ✱ | Delete a certificate template | teach | `mcp` |
| `delete_class` ✱ | Delete a class | teach | `mcp` |
| `delete_course` ✱ | Delete a course | teach, manageOrg | `mcp` |
| `delete_course_file` ✱ | Delete a course handout | teach | `mcp` |
| `delete_diagram` ✱ | Delete a diagram | teach | `mcp` |
| `delete_diagram_file` ✱ | Delete a diagram's file | teach | `mcp` |
| `delete_lab_comment` | Delete a submission comment | teach | `mcp` |
| `delete_lab_task` ✱ | Delete a lab task | teach | `mcp` |
| `delete_lesson` ✱ | Delete a lesson | teach | `mcp` |
| `delete_module` ✱ | Delete a module | teach | `mcp` |
| `delete_presentation` ✱ | Delete a presentation | teach | `mcp` |
| `delete_question_bank` ✱ | Delete a question bank | teach | `mcp` |
| `delete_slide_design` ✱ | Delete an organisation slide design | manageOrg | `mcp` |
| `delete_topic_kit_module` ✱ | Delete a module template | teach | `mcp` |
| `delete_topic_kit_version` ✱ | Delete a draft version | teach | `mcp` |
| `delete_translated_document` ✱ | Delete a translated document | teach | `mcp` |
| `delete_video` ✱ | Delete a recording | teach | `mcp` |
| `delete_video_captions` | Delete a caption language | teach | `mcp` |
| `delete_whiteboard` ✱ | Delete a whiteboard | teach | `mcp` |
| `diagram_link_targets` | What diagram nodes can link to | teach | `mcp` |
| `dismiss_lesson_revision` | Discard a drafted lesson revision | teach | `mcp` |
| `end_live_session` | End a live session | teach | `mcp` |
| `evaluation_options` | Evaluation questionnaires and targets | teach, manageOrg | `mcp` |
| `evaluation_results` | Evaluation results | teach, manageOrg | `mcp` |
| `export_course_cmi5` | Export a course as cmi5 | teach | `mcp` |
| `fire_class_workplace_event` ✱ | Send a manual event to the class | teach | `mcp` |
| `generate_cover_draft` ✱ | Make a cover picture with AI | teach | `mcp` |
| `generate_slide_image` ✱ | Draw a picture for a slide with AI | teach | `mcp` |
| `get_ai_video_job` | An AI video job | teach | `mcp` |
| `get_ai_video_template` | An AI video template | teach | `mcp` |
| `get_class` | Get a class | teach | `mcp` |
| `get_course_assignments` | Who has a course | teach | `mcp` |
| `get_course_design` | A course's design | teach | `mcp` |
| `get_course_freshness` | Get a course's outdated lessons | teach | `mcp` |
| `get_course_knowledge_audience` | Who may take a course drafted from knowledge | teach | `mcp` |
| `get_course_translations` | Course translations | teach | `mcp` |
| `get_course_version` | A course version | teach | `mcp` |
| `get_live_resource_calendar` | Read resource reservations | teach, manageOrg | `mcp` |
| `get_question_bank` | A question bank | teach | `mcp` |
| `get_student` | Student overview | teach | `mcp` |
| `get_topic_kit` | A topic kit | teach | `mcp` |
| `get_translated_document` | A translated document | teach | `mcp` |
| `grade_lab_submission` | Grade a lab submission | teach | `mcp` |
| `grade_submission` | Grade an assignment submission | teach | `mcp` |
| `grading_queue` | Submissions to grade | teach | `mcp` |
| `illustrate_course` | Illustrate a course | teach | `mcp` |
| `image_sources` | Where cover pictures can come from | teach | `mcp` |
| `insert_media_into_course` | Put a recording into a course | teach | `mcp` |
| `lab_task_overview` | Lab task overview | teach | `mcp` |
| `list_ai_avatars` | List AI video avatars | teach | `mcp` |
| `list_ai_video_jobs` | List AI video jobs | teach | `mcp` |
| `list_archived_courses` | Archived courses | teach, manageOrg | `mcp` |
| `list_classes` | List classes | teach | `mcp` |
| `list_cmi5_exports` | List cmi5 exports | teach | `mcp` |
| `list_diagrams` | Diagrams | teach | `mcp` |
| `list_evaluation_rounds` | Evaluation rounds | teach, manageOrg | `mcp` |
| `list_live_resources` | List rooms and equipment | teach, manageOrg | `mcp` |
| `list_media_library` | List the Studio media library | teach | `mcp` |
| `list_presentations` | List presentations | teach | `mcp` |
| `list_question_banks` | Question banks | teach | `mcp` |
| `list_removable_courses` | Courses I may deactivate, archive or delete | teach, manageOrg | `mcp` |
| `list_team_course_orders` | Courses ordered for teams | teach | `mcp` |
| `list_topic_kits` | Topic kits of the course factory | teach | `mcp` |
| `list_whiteboards` | List whiteboards | teach | `mcp` |
| `live_session_materials` | A live session's prepared content | teach | `mcp` |
| `live_session_trainers` | Possible co-presenters | teach | `mcp` |
| `live_tutor_avatars` | Live tutor avatars | teach | `mcp` |
| `live_tutor_settings` | Live tutor settings | teach | `mcp` |
| `live_tutor_voices` | Live tutor voices | teach | `mcp` |
| `make_course_audio` ✱ | Make an audio version of a course | teach | `mcp` |
| `make_course_videos` ✱ | Make avatar videos for a course | teach | `mcp` |
| `manage_live_session` | A live session's registrations | teach, mentor, manageOrg | `mcp` |
| `manage_live_waitlist` | Read session waitlist | teach, manageOrg | `mcp` |
| `message_breakout_rooms` | Message every breakout room | teach, mentor, manageOrg | `mcp` |
| `move_presentation` | Move on in what is shown | teach, mentor, manageOrg | `mcp` |
| `move_to_breakout_rooms` | Move people between breakout rooms | teach, mentor, manageOrg | `mcp` |
| `mute_participant` | Mute someone | teach, mentor, manageOrg | `mcp` |
| `narrate_course` ✱ | Read a course aloud | teach | `mcp` |
| `new_live_invite_code` | Renew a live session's invite link | teach, mentor, manageOrg | `mcp` |
| `open_breakout_rooms` | Open breakout rooms | teach | `mcp` |
| `open_evaluation_round` | Open evaluation round | teach, manageOrg | `mcp` |
| `open_live_questions` | Open questions from past sessions | teach | `mcp` |
| `order_team_course` ✱ | Have a course made for teams | teach | `mcp` |
| `organisation_overview` | Organisation overview | manageOrg | `mcp` |
| `present_on_stage` | Show content on the stage | teach | `mcp` |
| `presentation_video_prompt` | Brief for a presentation video | teach | `mcp` |
| `preview_certificate_template` | Preview a certificate template | teach | `mcp` |
| `publish_course` | Publish a course | teach | `mcp` |
| `put_on_stage` | Bring someone on stage | teach, mentor, manageOrg | `mcp` |
| `reactivate_course` | Reactivate a course | teach, manageOrg | `mcp` |
| `remove_class_member` | Remove someone from a class | teach | `mcp` |
| `remove_course_cover` | Remove a course cover | teach | `mcp` |
| `remove_live_waitlist_user` | Remove a waitlist entry | teach, manageOrg | `mcp` |
| `remove_participant` ✱ | Remove someone from a session | teach, mentor, manageOrg | `mcp` |
| `rename_breakout_room` | Rename a breakout room | teach, mentor, manageOrg | `mcp` |
| `rename_module` | Rename a module | teach | `mcp` |
| `rename_video` | Rename a recording | teach | `mcp` |
| `render_video` | Cut a new video from recordings | teach | `mcp` |
| `reprocess_video` | Reprocess a video | teach | `mcp` |
| `reset_my_course_progress` ✱ | Start a course over (trainers) | teach | `mcp` |
| `return_topic_kit_step` ✱ | Send a run's step back | teach | `mcp` |
| `review_live_answer_draft` | Publish or discard an AI answer draft | teach, mentor, manageOrg | `mcp` |
| `revise_evaluation_form` | Revise questionnaire | teach, manageOrg | `mcp` |
| `revise_lesson_from_sources` | Draft a lesson again from its sources | teach | `mcp` |
| `revoke_cmi5_export` | Revoke a cmi5 export | teach | `mcp` |
| `save_certificate_template` | Save a certificate template | teach | `mcp` |
| `save_topic_kit_block` | Save a block of a topic kit | teach | `mcp` |
| `save_topic_kit_competencies` | Save a topic's competencies | teach | `mcp` |
| `save_topic_kit_module` | Save a module template | teach | `mcp` |
| `save_topic_kit_project` ✱ | Save a project template | teach | `mcp` |
| `schedule_live_series` | Schedule a series of live sessions | teach | `mcp` |
| `schedule_live_session` | Schedule a live session | teach | `mcp` |
| `search_stock_photos` | Search a photo library | teach | `mcp` |
| `set_breakout_timer` | Set the breakout time | teach, mentor, manageOrg | `mcp` |
| `set_class_branch` | Switch a deep dive or way on or off for a class | teach | `mcp` |
| `set_class_lab_settings` | Set the lab time of a class | teach | `mcp` |
| `set_course_design` | Choose a course's design | teach | `mcp` |
| `set_course_downloads` | Allow downloads of a course | teach | `mcp` |
| `set_course_language` | Make a course a language course | teach | `mcp` |
| `set_course_material` | Set a course's material kit | teach | `mcp` |
| `set_course_preview_video` | Set a course's preview video | teach | `mcp` |
| `set_cover_from_stock` | Use a library photo as cover | teach | `mcp` |
| `set_live_captions` | Turn live captions on or off | teach, mentor, manageOrg | `mcp` |
| `set_live_session_materials` | Prepare content for a live session | teach | `mcp` |
| `set_live_tutor_settings` | Set up a course's live tutor | teach | `mcp` |
| `set_my_slide_design` | Choose my default slide design | teach | `mcp` |
| `set_organisation_slide_design` | Choose the organisation's default slide design | manageOrg | `mcp` |
| `set_program_blocks` | Set a programme's blocks | teach | `mcp` |
| `set_video_captions` | Set video captions | teach | `mcp` |
| `slide_designs` | Slide designs | teach | `mcp` |
| `start_live_session` | Start a live session | teach | `mcp` |
| `start_topic_kit_block` ✱ | Have a block written | teach | `mcp` |
| `start_topic_kit_blocks` ✱ | Have every due block written | teach | `mcp` |
| `start_topic_kit_translation` ✱ | Have a topic translated | teach | `mcp` |
| `take_cover_draft` | Take the AI cover draft | teach | `mcp` |
| `teaching_demand` | What learners ask for | teach | `mcp` |
| `toggle_breakout_board` | Open or close a room's whiteboard | teach, mentor, manageOrg | `mcp` |
| `topic_kit_block` | A block of a topic kit | teach | `mcp` |
| `topic_kit_composition` | A course composed from a topic kit | teach | `mcp` |
| `topic_kit_estimate` | What writing a block costs about | teach | `mcp` |
| `topic_kit_job` | One run of the course factory | teach | `mcp` |
| `topic_kit_jobs` | The factory's runs on a topic | teach | `mcp` |
| `topic_kit_project` | A project template of a topic kit | teach | `mcp` |
| `topic_kit_research` | A topic's research | teach | `mcp` |
| `topic_kit_sources` | A topic's sources | teach | `mcp` |
| `topic_kit_translations` | A topic's other languages | teach | `mcp` |
| `topic_kit_version` | A block version with its checks | teach | `mcp` |
| `translate_course` | Copy a course into another language | teach | `mcp` |
| `translate_document` ✱ | Translate a document with DeepL | teach | `mcp` |
| `translate_lesson` | Translate a lesson | teach | `mcp` |
| `translate_text` | Translate a text | teach | `mcp` |
| `translate_video_captions` ✱ | Translate a video's captions | teach | `mcp` |
| `translated_document_file` | Download a translated document | teach | `mcp` |
| `translated_documents` | Translated documents | teach | `mcp` |
| `translation_languages` | List translation languages | teach | `mcp` |
| `translation_status` | Is DeepL connected | teach | `mcp` |
| `translation_usage` | DeepL usage | teach | `mcp` |
| `turn_off_camera` | Switch someone's camera off | teach, mentor, manageOrg | `mcp` |
| `unarchive_course` | Take a course out of the archive | teach, manageOrg | `mcp` |
| `unassign_course_from_class` | Unassign a course from a class | teach | `mcp` |
| `unassign_course_from_person` | Take a course away from a person | teach | `mcp` |
| `update_branch_point` | Change a deep dive or a choice | teach | `mcp` |
| `update_class` | Rename a class | teach | `mcp` |
| `update_course_settings` | Course title, description, access, catalog and price | teach | `mcp` |
| `update_diagram` | Update a diagram | teach | `mcp` |
| `update_lab_task` | Change a lab task | teach | `mcp` |
| `update_lesson` | Update a lesson | teach | `mcp` |
| `update_link` | Take over a linked course's newest version | teach | `mcp` |
| `update_live_resource` | Update a live resource | manageOrg | `mcp` |
| `update_live_session` | Change a live session | teach, mentor, manageOrg | `mcp` |
| `update_presentation` | Update a presentation | teach | `mcp` |
| `update_question_bank` | Replace a question bank | teach | `mcp` |
| `update_slide_design` | Change an organisation slide design | manageOrg | `mcp` |
| `update_topic_kit` | Change a topic kit | teach | `mcp` |
| `update_topic_kit_version` | Change a draft version | teach | `mcp` |
| `update_whiteboard` | Update a whiteboard | teach | `mcp` |
| `upload_course_cover` | Upload a course cover | teach | `mcp` |
| `upload_course_file` | Add a handout to a course | teach | `mcp` |
| `upload_diagram_file` | Attach a file to a diagram | teach | `mcp` |
| `upload_learning_package` | Upload a content package | teach | `mcp` |
| `upload_presentation_image` | Upload a picture for a deck | teach | `mcp` |
| `upload_presentation_media` | Upload a sound or film for a deck | teach | `mcp` |
| `upload_presentation_pdf` | Upload a presentation's PDF | teach | `mcp` |
| `upload_scorm_package` | Upload a SCORM package | teach | `mcp` |
| `upload_slide_design_logo` | Upload a logo for slide designs | manageOrg | `mcp` |
| `upload_video_source` | Upload a video's file | teach | `mcp` |
| `video_source_file` | Download a video's original file | teach | `mcp` |
| `write_slide_scripts` ✱ | Write presenter texts for slides | teach | `mcp` |
| `write_video_script` ✱ | Write a video script | teach | `mcp` |

## creative (83)

Creative Space: rooms, canvases, boards, projects, submissions and feedback.

| Tool | What it does | Who | Scope |
|---|---|---|---|
| `accept_creative_invitation` | Accept a room invitation | learn | `learn:write` |
| `add_creative_feedback` | Comment on a kept state | learn | `learn:write` |
| `add_creative_room_date` | Add a date to a room | learn | `learn:write` |
| `add_creative_task` | Add a task to a project | learn | `learn:write` |
| `add_material` | Add a thing to the material catalog | manageOrg | `mcp` |
| `answer_creative_perception_test` ✱ | Answer a perception test | learn | `learn:write` |
| `archive_material` | Archive a material catalog entry | manageOrg | `mcp` |
| `archive_material_kit` | Archive a material kit | teach | `mcp` |
| `ask_canvas_assistant` ✱ | Ask the canvas assistant | learn | `learn:write` |
| `attach_material_kit` | Attach a material kit | teach | `mcp` |
| `cancel_creative_copy` | Cancel a copy | learn | `learn:write` |
| `close_creative_perception_test` | Close or reopen a perception test | learn | `learn:write` |
| `copy_creative_files` | Copy files between canvases | learn | `learn:write` |
| `copy_creative_version` | Copy a kept state into a new draft | learn | `learn:write` |
| `create_creative_board` | Set up a board | learn | `learn:write` |
| `create_creative_perception_test` | Ask how others see my work | learn | `learn:write` |
| `create_creative_project` | Create a project | learn | `learn:write` |
| `create_creative_room` | Create a Creative Space room | learn | `learn:write` |
| `create_creative_work` | Start a draft | learn | `learn:write` |
| `create_material_kit` | Create a material kit | teach | `mcp` |
| `creative_access` | Creative Space access | learn | `learn:read` |
| `creative_assistant_access` | Canvas assistant availability | learn | `learn:read` |
| `creative_code_tile_run` | A code tile's run | learn | `learn:read` |
| `creative_copies` | Copies being made in a room | learn | `learn:read` |
| `creative_file` | Download a draft's file | learn | `learn:read` |
| `creative_kit_export` | Packing or shipping list as CSV | learn | `learn:read` |
| `creative_perception_tests` | Perception tests of a kept state | learn | `learn:read` |
| `creative_project_groups` | A project's groups | learn | `learn:read` |
| `creative_project_kit` | A project's material kit | learn | `learn:read` |
| `creative_review_file` | Download a file of a kept state | learn | `learn:read` |
| `creative_reviews` | Kept states shared for review | learn | `learn:read` |
| `creative_room_canvases` | A room's canvases and boards | learn | `learn:read` |
| `creative_room_class` | A room's class link | teach | `mcp` |
| `creative_room_dates` | A room's dates | learn | `learn:read` |
| `creative_work_versions` | Kept states of a draft | learn | `learn:read` |
| `delete_creative_room_date` ✱ | Delete a room's date | learn | `learn:write` |
| `delete_creative_work` ✱ | Delete a draft | learn | `learn:write` |
| `detach_material_kit` | Take a material kit off | teach | `mcp` |
| `get_creative_canvas` | Read a canvas | learn | `learn:read` |
| `get_creative_perception_test` | A perception test | learn | `learn:read` |
| `get_creative_project` | A project | learn | `learn:read` |
| `get_creative_review` | A kept state for review | learn | `learn:read` |
| `get_creative_room` | A Creative Space room | learn | `learn:read` |
| `get_creative_version` | Read a kept state | learn | `learn:read` |
| `get_creative_work` | Read a draft | learn | `learn:read` |
| `import_default_materials` | Take things from the standard material list | manageOrg | `mcp` |
| `invite_to_creative_room` | Invite someone to a room | learn | `learn:write` |
| `link_creative_room_class` | Link a room to a class | teach | `mcp` |
| `list_creative_projects` | Projects in a room | learn | `learn:read` |
| `list_creative_rooms` | My Creative Space rooms | learn | `learn:read` |
| `list_creative_work` | Work in a room | learn | `learn:read` |
| `list_material_kits` | Material kits | teach | `mcp` |
| `material_catalog` | Material catalog | teach, manageOrg | `mcp` |
| `material_from_link` | Read a shop's page for a material | teach, manageOrg | `mcp` |
| `material_kit_places` | Where kits are used | teach | `mcp` |
| `my_creative_canvases` | My canvases across rooms | learn | `learn:read` |
| `open_class_room` | Open a class's room | teach | `mcp` |
| `rename_creative_version` | Name a kept state | learn | `learn:write` |
| `resolve_creative_feedback` | Resolve feedback | learn | `learn:write` |
| `review_creative_submission` | Review a submission | learn | `learn:write` |
| `run_creative_code_tile` | Run a canvas code tile | learn | `learn:write` |
| `save_creative_canvas_elements` | Change a canvas | learn | `learn:write` |
| `save_creative_version` | Keep a state of a draft | learn | `learn:write` |
| `set_creative_project_groups` | Set a project's groups | learn | `learn:write` |
| `set_creative_space_enabled` | Switch Creative Space on or off | manageOrg | `mcp` |
| `set_material_free_input` | Allow or stop own materials | manageOrg | `mcp` |
| `share_creative_version` | Share a kept state for review | learn | `learn:write` |
| `share_creative_work` | Share a draft | learn | `learn:write` |
| `standard_materials` | The standard material list | teach, manageOrg | `mcp` |
| `submit_creative_task` ✱ | Submit work for a task | learn | `learn:write` |
| `update_creative_board` | Change or remove a board | learn | `learn:write` |
| `update_creative_kit_package` | Update a kit package | learn | `learn:write` |
| `update_creative_member` | Change or remove a room member | learn | `learn:write` |
| `update_creative_project` | Change a project | learn | `learn:write` |
| `update_creative_room` | Change a room | learn | `learn:write` |
| `update_creative_room_date` | Change a room's date | learn | `learn:write` |
| `update_creative_task` | Change a task | learn | `learn:write` |
| `update_creative_work` | Change a draft | learn | `learn:write` |
| `update_material` | Change a material catalog entry | manageOrg | `mcp` |
| `update_material_kit` | Change a material kit | teach | `mcp` |
| `upload_creative_file` | Upload a file to a draft or canvas | learn | `learn:write` |
| `upload_material_picture` | Upload a picture of a material | teach, manageOrg | `mcp` |
| `withdraw_creative_submission` ✱ | Withdraw a submission | learn | `learn:write` |

## exchange (114)

Exchange: mentoring, community board, messages, groups, support tickets.

| Tool | What it does | Who | Scope |
|---|---|---|---|
| `add_group_member` | Add a group member | learn | `learn:write` |
| `add_mentor_slots` | Add mentoring time slots | mentor | `mcp` |
| `add_mentoring_course` | Add a course to mentoring | learn | `learn:write` |
| `add_mentoring_milestone` | Add a mentoring milestone | mentor | `mcp` |
| `add_mentoring_task` | Add a mentoring task | learn | `learn:write` |
| `attach_ticket_file` | Attach a file to my ticket message | learn | `learn:write` |
| `block_person` | Block someone in messages | learn | `messages` |
| `blocked_people` | People I blocked | learn | `messages` |
| `book_in_mentoring_workspace` | Book the next mentoring appointment | learn | `learn:write` |
| `book_mentor` | Book a mentor | learn | `learn:write` |
| `book_mentoring_package_on_invoice` ✱ | Book a mentoring package on invoice | learn | `purchase` |
| `booking_calendar_file` | A booking as calendar file | learn | `learn:read` |
| `buy_mentoring_package` ✱ | Buy a mentoring package | learn | `purchase` |
| `cancel_booking` | Cancel a booking | learn | `learn:write` |
| `community_board` | The community board | learn | `learn:read` |
| `community_file` | Download a board file | learn | `learn:read` |
| `community_post_link_previews` | Link previews of a post | learn | `learn:read` |
| `community_reports` | Reported community posts | teach, manageOrg | `mcp` |
| `create_community_area` | Create a community area | teach, manageOrg | `mcp` |
| `create_community_topic` | Open a community topic | learn | `learn:write` |
| `create_group` | Create a group | learn | `learn:write` |
| `create_group_document` | Create a shared document | learn | `learn:write` |
| `create_mentoring_diagram` | Create a mentoring diagram | learn | `learn:write` |
| `create_mentoring_doc` | Create a shared mentoring document | learn | `learn:write` |
| `create_mentoring_package` | Offer a mentoring package | mentor | `mcp` |
| `create_mentoring_whiteboard` | Create a mentoring whiteboard | learn | `learn:write` |
| `create_ticket_reply` | Add a prepared ticket answer | manageOrg | `mcp` |
| `delete_community_post` ✱ | Delete a community post | learn | `learn:write` |
| `delete_mentor_slot` | Delete a time slot | mentor | `mcp` |
| `delete_mentoring_diagram` ✱ | Delete a mentoring diagram | learn | `learn:write` |
| `delete_mentoring_doc` ✱ | Delete a shared mentoring document | learn | `learn:write` |
| `delete_mentoring_file` ✱ | Delete a mentoring file | learn | `learn:write` |
| `delete_mentoring_message` ✱ | Take back a mentoring chat message | learn | `learn:write` |
| `delete_mentoring_milestone` ✱ | Delete a mentoring milestone | mentor | `mcp` |
| `delete_mentoring_package` ✱ | Delete a mentoring package | mentor, manageFinance | `mcp` |
| `delete_mentoring_task` ✱ | Delete a mentoring task | learn | `learn:write` |
| `delete_mentoring_whiteboard` ✱ | Delete a mentoring whiteboard | learn | `learn:write` |
| `delete_ticket_reply` ✱ | Delete a prepared ticket answer | manageOrg | `mcp` |
| `edit_community_post` | Edit my community post | learn | `learn:write` |
| `escalate_ticket` | Hand a ticket on to the platform | manageOrg | `mcp` |
| `find_people_to_message` | Find people to write to | learn | `messages` |
| `get_group` | Get a group | learn | `learn:read` |
| `get_mentoring_diagram` | A mentoring diagram | learn | `learn:read` |
| `get_mentoring_doc` | A shared mentoring document | learn | `learn:read` |
| `get_mentoring_whiteboard` | A mentoring whiteboard | learn | `learn:read` |
| `get_mentoring_workspace` | A mentoring workspace | learn | `learn:read` |
| `get_my_mentor_profile` | My mentor profile | mentor | `mcp` |
| `get_ticket` | A support ticket | learn | `learn:read` |
| `like_community_post` | Like a community post | learn | `learn:write` |
| `list_bookings` | List my bookings | learn | `learn:read` |
| `list_community_topics` | Community topics | learn | `learn:read` |
| `list_groups` | List my groups | learn | `learn:read` |
| `list_mentors` | List mentors | learn | `learn:read` |
| `list_messages` ★ | My messages | learn | `messages` |
| `list_platform_messages` | Messages from the platform's team | learn | `messages` |
| `list_ticket_replies` | Prepared ticket answers | manageOrg | `mcp` |
| `list_tickets` | Support tickets | learn | `learn:read` |
| `mark_mentoring_chat_read` | Mark the mentoring chat read | learn | `learn:write` |
| `mentoring_course_options` | Courses to add to mentoring | learn | `learn:read` |
| `mentoring_courses` | Courses in a mentoring workspace | learn | `learn:read` |
| `mentoring_file` | Download a mentoring file | learn | `learn:read` |
| `mentoring_files` | Files of a mentoring workspace | learn | `learn:read` |
| `mentoring_library` | Documents and boards of mentoring | learn | `learn:read` |
| `mentoring_messages` | Mentoring chat | learn | `learn:read` |
| `mentoring_order_status` | A mentoring package order | learn | `purchase` |
| `mentoring_plan` | Plan of a mentoring workspace | learn | `learn:read` |
| `merge_ticket` ✱ | Merge a ticket into another | manageOrg | `mcp` |
| `message_contacts` | People I know to write to | learn | `messages` |
| `mute_community_author` | Mute someone in an area | teach, manageOrg | `mcp` |
| `my_content_reports` | My reports | learn | `learn:read` |
| `my_mentoring` | My mentoring | learn | `learn:read` |
| `my_mentoring_packages` | My mentoring packages | mentor | `mcp` |
| `open_creative_room_board` | A class room's board area | learn | `learn:read` |
| `open_ticket` | Open a support ticket | learn | `learn:write` |
| `platform_messages_unread` | Unread platform messages | learn | `messages` |
| `rate_ticket` | Rate a solved ticket | learn | `learn:write` |
| `read_community_topic` | Read a community topic | learn | `learn:read` |
| `read_conversation` ★ | Read a conversation | learn | `messages` |
| `read_platform_conversation` | Read a platform conversation | learn | `messages` |
| `remove_group_member` | Remove a group member | learn | `learn:write` |
| `remove_mentoring_course` | Remove a course from mentoring | learn | `learn:write` |
| `rename_mentoring_doc` | Rename a shared mentoring document | learn | `learn:write` |
| `reply_in_community_topic` | Reply in a community topic | learn | `learn:write` |
| `reply_in_conversation` ★ | Reply in a conversation | learn | `messages` |
| `reply_to_platform_team` | Answer the platform's team | learn | `messages` |
| `reply_to_ticket` | Answer in a support ticket | learn | `learn:write` |
| `report_community_post` | Report a community post | learn | `learn:write` |
| `report_message` | Report a message | learn | `messages` |
| `report_platform_message` | Report a platform message | learn | `messages` |
| `resolve_community_report` | Decide on a reported post | teach, manageOrg | `mcp` |
| `save_booking_notes` | Save session notes | learn | `learn:write` |
| `send_mentoring_message` | Write in the mentoring chat | learn | `learn:write` |
| `set_community_translation` | Offer translation on the board | manageOrg | `mcp` |
| `share_mentoring_file` | Share a file in mentoring | learn | `learn:write` |
| `start_conversation` | Write a new message | learn | `messages` |
| `take_free_mentoring_package` | Take a free mentoring package | learn | `purchase` |
| `ticket_assignees` | Who can take a ticket | manageOrg | `mcp` |
| `ticket_file` | Download a ticket's file | learn | `learn:read` |
| `translate_community_post` | Translate a community post | learn | `learn:write` |
| `unblock_person` | Unblock someone | learn | `messages` |
| `unmute_community_author` | Let someone post again | teach, manageOrg | `mcp` |
| `unread_messages_count` ★ | Unread messages | learn | `messages` |
| `update_community_area` | Change a community area | teach, manageOrg | `mcp` |
| `update_community_topic` | Change a community topic | learn | `learn:write` |
| `update_mentoring_course` | Change a course in mentoring | mentor | `mcp` |
| `update_mentoring_diagram` | Change a mentoring diagram | learn | `learn:write` |
| `update_mentoring_milestone` | Change a mentoring milestone | mentor | `mcp` |
| `update_mentoring_package` | Change a mentoring package | mentor, manageFinance | `mcp` |
| `update_mentoring_task` | Update a mentoring task | learn | `learn:write` |
| `update_mentoring_whiteboard` | Change a mentoring whiteboard | learn | `learn:write` |
| `update_mentoring_workspace` | Change a mentoring workspace | learn | `learn:write` |
| `update_my_mentor_profile` | Update my mentor profile | mentor | `mcp` |
| `update_ticket` | Change or close a ticket | learn | `learn:write` |
| `upload_community_file` | Upload a picture or attachment for the board | learn | `learn:write` |

## people (65)

People: teams, reporting lines, skills, evidence, mandatory trainings and reports.

| Tool | What it does | Who | Scope |
|---|---|---|---|
| `add_team_members` | Add people to a team | manageOrg | `mcp` |
| `add_team_training` | Require a training of a team | manageHr | `mcp` |
| `add_topic_prerequisite` | Add a prerequisite | teach | `mcp` |
| `automation_rule_runs` | What a rule did | manageHr | `mcp` |
| `automation_rules` | Automation rules | manageHr | `mcp` |
| `bulk_invite` | Invite many people | manageOrg | `mcp` |
| `change_role` | Change a person's role | manageOrg | `mcp` |
| `compliance_overview` | Compliance with required trainings | teach, manageHr | `mcp` |
| `compliance_person` | A person's required trainings | teach, manageHr | `mcp` |
| `compliance_requirement` | Compliance of one required training | teach, manageHr | `mcp` |
| `create_automation_rule` | Create an automation rule | manageHr | `mcp` |
| `create_external_training` | Record approved external training | manageHr | `mcp` |
| `create_job_profile` | Create job profile | manageOrg | `mcp` |
| `create_job_skill` | Create skill | manageOrg | `mcp` |
| `create_rule_team` | Create a team that follows conditions | manageHr | `mcp` |
| `create_team` | Create a team | manageOrg | `mcp` |
| `delete_automation_rule` ✱ | Delete an automation rule | manageHr | `mcp` |
| `delete_team` ✱ | Delete a team | manageOrg | `mcp` |
| `disconnect_hr` ✱ | Disconnect the HR system | manageOrg | `mcp` |
| `erase_person` ✱ | Erase a person | manageOrg | `mcp` |
| `export_person_data` | Export a person's data | manageOrg | `mcp` |
| `find_directory_groups` | Find directory groups | manageOrg | `mcp` |
| `find_esco_skills` | Find ESCO skills | manageOrg | `mcp` |
| `fit_learning_model` | Re-fit the learning model | manageOrg | `mcp` |
| `get_team` | A team | manageOrg, manageHr | `mcp` |
| `hr_connection` | HR system connection | manageOrg | `mcp` |
| `hr_evidence` | Training evidence sent to HR | manageOrg | `mcp` |
| `hr_evidence_targets` | Where HR keeps evidence | manageOrg | `mcp` |
| `hr_fields` | Fields of the HR system | manageOrg | `mcp` |
| `hr_run_items` | What an HR run did | manageOrg | `mcp` |
| `import_employment` | Import employment data | manageOrg, manageHr | `mcp` |
| `import_external_trainings` | Import training history | manageHr | `mcp` |
| `invite_person` | Invite a person | manageOrg | `mcp` |
| `learning_model_parameters` | Learning model parameters | manageOrg | `mcp` |
| `link_esco_skill` | Link a skill to ESCO | manageOrg | `mcp` |
| `list_employment` | Employment data | manageOrg, manageHr | `mcp` |
| `list_people` | List people | teach | `mcp` |
| `list_team_leads` | Team leaders | manageOrg, manageHr | `mcp` |
| `list_teams` | Teams | manageOrg, manageHr | `mcp` |
| `list_users` | Everyone in the organisation | manageOrg | `mcp` |
| `preview_automation_rule` | Preview an automation rule | manageHr | `mcp` |
| `preview_hr_sync` | Preview an HR sync | manageOrg | `mcp` |
| `remove_hr_webhook` ✱ | Remove the HR webhook | manageOrg | `mcp` |
| `remove_team_member` ✱ | Remove a person from a team | manageOrg | `mcp` |
| `remove_team_training` ✱ | Stop requiring a training | manageHr | `mcp` |
| `remove_topic_prerequisite` | Remove a prerequisite | teach | `mcp` |
| `resend_invitation` | Resend an invitation | manageOrg | `mcp` |
| `retry_hr_evidence` | Send evidence to HR again | manageOrg | `mcp` |
| `revise_job_profile` | Revise or archive job profile | manageOrg | `mcp` |
| `run_automation_rule` ✱ | Run an automation rule now | manageHr | `mcp` |
| `run_hr_sync` ✱ | Run the HR sync now | manageOrg | `mcp` |
| `save_hr_evidence` | Send training evidence to HR | manageOrg | `mcp` |
| `send_password_reset` | Send a password reset link | manageOrg | `mcp` |
| `set_overdue_escalation` | Escalation of overdue trainings | manageHr | `mcp` |
| `set_team_leads` | Set team leaders | manageOrg, manageHr | `mcp` |
| `staff_estimate` | Learning estimate for staff | manageHr | `mcp` |
| `start_hr_oauth` | Allow OrangeHRM access | manageOrg | `mcp` |
| `suspend_person` ✱ | Suspend a person or let them in again | manageOrg | `mcp` |
| `sync_team` | Sync a team with its directory group | manageOrg | `mcp` |
| `update_automation_rule` | Change an automation rule | manageHr | `mcp` |
| `update_employment` | Update employment data | manageOrg, manageHr | `mcp` |
| `update_person_profile` | Change a person's name or email | manageOrg | `mcp` |
| `update_rule_team` | Change a team that follows conditions | manageHr | `mcp` |
| `update_team` ✱ | Change a team | manageOrg | `mcp` |
| `update_team_training` | Change a required training | manageHr | `mcp` |

## manage (190)

Administration: organisation, sign-in, integrations, knowledge, AI, branding, retention.

| Tool | What it does | Who | Scope |
|---|---|---|---|
| `activate_company_sign_in` | Activate company sign-in | manageOrg | `mcp` |
| `activity_log` | Activity log | manageOrg | `mcp` |
| `add_company_sign_in_domain` | Add company sign-in domain | manageOrg | `mcp` |
| `add_lti_platform` | Connect an LMS | manageOrg | `mcp` |
| `add_portal_domain` | Add portal domain | manageOrg | `mcp` |
| `agent_rule` | AI agents in the organisation | manageOrg | `mcp` |
| `ai_for_learners` | AI for learners | manageOrg | `mcp` |
| `ai_function_recipients` | Who receives each AI function's data | manageOrg | `mcp` |
| `ai_functions` | AI functions that assess people | manageOrg | `mcp` |
| `ai_setup` | The organisation's AI | manageOrg | `mcp` |
| `ai_speech_languages` | Languages the assistants speak | manageOrg | `mcp` |
| `ai_usage` | The organisation's AI use per provider and model | manageOrg | `mcp` |
| `browse_knowledge_connector` | Browse a knowledge source | manageOrg | `mcp` |
| `buy_organisation_addon` ✱ | Buy an add-on | manageFinance | `mcp` |
| `cancel_recurring_addon` ✱ | Cancel an add-on on the plan | manageFinance | `mcp` |
| `check_ai_connection` | Check an AI provider | manageOrg | `mcp` |
| `choose_payout_provider` ✱ | How the organisation is paid | manageFinance | `mcp` |
| `company_sign_in` | Company sign-in connections | manageOrg | `mcp` |
| `company_sign_in_test_result` | Company sign-in test result | manageOrg | `mcp` |
| `confirm_knowledge_document_validity` | Confirm a knowledge document's version and validity | manageOrg | `mcp` |
| `confirm_knowledge_topics` | Confirm knowledge topics | manageOrg | `mcp` |
| `connect_marketplace_mollie` | Connect Mollie | manageFinance | `mcp` |
| `connect_marketplace_stripe` | Connect Stripe for payouts | manageFinance | `mcp` |
| `course_knowledge_audience` | Who could take a course from knowledge | teach | `mcp` |
| `course_request_settings` | Course order settings | teach | `mcp` |
| `create_course_offer` | Create a course offer | manageOrg | `mcp` |
| `create_knowledge_source` | Add a knowledge source | manageOrg | `mcp` |
| `create_knowledge_topic` | Add a knowledge topic | manageOrg | `mcp` |
| `create_saml_connection` | Connect a SAML identity provider | manageOrg | `mcp` |
| `create_webhook` | Create webhook | manageOrg | `mcp` |
| `deactivate_company_sign_in` | Deactivate company sign-in | manageOrg | `mcp` |
| `decide_knowledge_conflict` | Decide on a knowledge conflict | manageOrg | `mcp` |
| `decide_knowledge_document` ✱ | Decide on a knowledge document | manageOrg | `mcp` |
| `default_delivery` | Default channel for notices | manageOrg | `mcp` |
| `delete_ai_connection` ✱ | Remove an AI provider | manageOrg | `mcp` |
| `delete_company_sign_in` ✱ | Delete a company sign-in | manageOrg | `mcp` |
| `delete_knowledge_connector` ✱ | Delete a knowledge connector | manageOrg | `mcp` |
| `delete_knowledge_source` ✱ | Delete a knowledge source | manageOrg | `mcp` |
| `delete_knowledge_topic` ✱ | Delete a knowledge topic | manageOrg | `mcp` |
| `delete_webhook` | Delete webhook | manageOrg | `mcp` |
| `disconnect_integration` ✱ | Disconnect an integration | manageOrg | `mcp` |
| `disconnect_marketplace_adyen` ✱ | Forget the Adyen account | manageFinance | `mcp` |
| `disconnect_marketplace_mangopay` ✱ | Forget the Mangopay account | manageFinance | `mcp` |
| `disconnect_marketplace_mollie` ✱ | Disconnect Mollie | manageFinance | `mcp` |
| `disconnect_marketplace_viva` ✱ | Forget the Viva account | manageFinance | `mcp` |
| `get_organisation_course_design` | The organisation's course design | teach | `mcp` |
| `get_person_knowledge_access` | What a person sees of the knowledge | manageOrg | `mcp` |
| `get_portal_branding` | Portal branding | manageOrg | `mcp` |
| `hold_retention` | Hold automatic cleanup | manageOrg | `mcp` |
| `install_slack` | Install the Slack app | manageOrg | `mcp` |
| `integration_events` | Public integration events | manageOrg | `mcp` |
| `integration_read_certificates` | Integration: certificates | manageOrg | `mcp` |
| `integration_read_courses` | Integration: courses | manageOrg | `mcp` |
| `integration_read_people` | Integration: people | manageOrg | `mcp` |
| `integration_read_training_records` | Integration: training-records | manageOrg | `mcp` |
| `keep_recurring_addon` ✱ | Keep a cancelled add-on | manageFinance | `mcp` |
| `knowledge_connector_catalog` | Knowledge connectors available | manageOrg | `mcp` |
| `knowledge_document` | A knowledge document | manageOrg | `mcp` |
| `knowledge_document_original` | A knowledge document's original | manageOrg | `mcp` |
| `knowledge_document_passages` | A knowledge document's passages | manageOrg | `mcp` |
| `knowledge_for_learners` | Knowledge for learners | manageOrg | `mcp` |
| `knowledge_map` | Knowledge map | manageOrg | `mcp` |
| `knowledge_settings` | Knowledge sources switch | manageOrg | `mcp` |
| `knowledge_trainer_scopes` | What trainers see of the knowledge | manageOrg | `mcp` |
| `lab_environment_settings` | What lab environments may use | manageOrg | `mcp` |
| `learning_tools` | Learning tools | teach | `mcp` |
| `list_ai_models` | Models an AI provider offers | manageOrg | `mcp` |
| `list_ai_voices` | Voices an AI provider offers | manageOrg | `mcp` |
| `list_all_groups` | List all groups | manageOrg | `mcp` |
| `list_company_knowledge_topics` | List topics of the organisation's knowledge | teach | `mcp` |
| `list_course_offers` | Course bundles and subscriptions | manageOrg | `mcp` |
| `list_encryption_keys` | List encryption keys | manageOrg | `mcp` |
| `list_integration_models` | Models of an integration | manageOrg | `mcp` |
| `list_integrations` | Integrations | manageOrg | `mcp` |
| `list_knowledge_access_areas` | List groups and labels from knowledge sources | manageOrg | `mcp` |
| `list_knowledge_conflicts` | List contradictions between documents | manageOrg | `mcp` |
| `list_knowledge_connectors` | List knowledge connectors | manageOrg | `mcp` |
| `list_knowledge_documents` | List knowledge documents | manageOrg | `mcp` |
| `list_knowledge_sources` | List knowledge sources | manageOrg | `mcp` |
| `list_knowledge_topics` | List knowledge topics | manageOrg | `mcp` |
| `list_lti_platforms` | List connected LMSs | manageOrg | `mcp` |
| `list_machine_clients` | List machine clients | manageOrg | `mcp` |
| `list_outdated_courses` | List courses whose sources changed | teach | `mcp` |
| `list_webhooks` | List webhooks | manageOrg | `mcp` |
| `live_recording_period` | How long live session recordings are kept | manageOrg | `mcp` |
| `live_search_knowledge_sources` | Search the knowledge sources live | manageOrg | `mcp` |
| `lti_tool_configuration` | LTI tool configuration | manageOrg | `mcp` |
| `marketplace_adyen` | Adyen account for the marketplace | manageFinance | `mcp` |
| `marketplace_commission_invoice` | A commission invoice | manageFinance | `mcp` |
| `marketplace_commission_invoice_by_number` | A commission invoice by its number | manageFinance | `mcp` |
| `marketplace_commission_invoices` | Commission invoices | manageFinance | `mcp` |
| `marketplace_mangopay` | Mangopay account for the marketplace | manageFinance | `mcp` |
| `marketplace_mollie` | Mollie account for the marketplace | manageFinance | `mcp` |
| `marketplace_payout_statement` | A payout's statement | manageFinance | `mcp` |
| `marketplace_payouts` | Marketplace payouts | manageFinance | `mcp` |
| `marketplace_seller` | Seller data | manageFinance | `mcp` |
| `marketplace_seller_report` | Yearly sellers' report | manageFinance | `mcp` |
| `marketplace_seller_report_csv` | Yearly sellers' report as CSV | manageFinance | `mcp` |
| `marketplace_statement` | Marketplace statement | manageFinance | `mcp` |
| `marketplace_stripe` | Stripe account for payouts | manageFinance | `mcp` |
| `marketplace_stripe_dashboard` | Stripe Express dashboard | manageFinance | `mcp` |
| `marketplace_viva` | Viva account for the marketplace | manageFinance | `mcp` |
| `next_step_marketplace_mangopay` | Next step at Mangopay | manageFinance | `mcp` |
| `onboard_marketplace_adyen` | Adyen onboarding | manageFinance | `mcp` |
| `onboard_marketplace_viva` | Viva invitation | manageFinance | `mcp` |
| `order_lab_node` ✱ | Order a lab node | manageFinance | `mcp` |
| `organisation_contracts` | The organisation's contracts | manageOrg | `mcp` |
| `organisation_lab_usage` | The organisation's lab use | manageOrg | `mcp` |
| `organisation_profile` | The organisation's profile | manageOrg | `mcp` |
| `organisation_tax_rates` | Own tax rates | manageFinance | `mcp` |
| `organisation_todos` | The organisation's to-dos | manageOrg | `mcp` |
| `outlook_calendar` | Outlook calendar | manageOrg | `mcp` |
| `pause_retention` | Pause retention cleanup | manageOrg | `mcp` |
| `preview_retention` | Preview retention changes | manageOrg | `mcp` |
| `propose_knowledge_topics` ✱ | Propose knowledge topics | manageOrg | `mcp` |
| `publish_archive_course_offer` | Publish or archive a course offer | manageOrg | `mcp` |
| `reencrypt_data` | Re-encrypt data | manageOrg | `mcp` |
| `refresh_knowledge_access` | Read directory groups again | manageOrg | `mcp` |
| `register_learning_tool` | Register learning tool | manageOrg | `mcp` |
| `release_retention_hold` ✱ | Release cleanup hold | manageOrg | `mcp` |
| `remove_company_sign_in_domain` ✱ | Remove a company sign-in domain | manageOrg | `mcp` |
| `remove_google_directory_access` ✱ | Remove Google directory access | manageOrg | `mcp` |
| `remove_lti_platform` | Disconnect an LMS | manageOrg | `mcp` |
| `remove_organisation_logo` ✱ | Remove the organisation's logo | manageOrg | `mcp` |
| `remove_outlook_calendar` ✱ | Stop writing to Outlook | manageOrg | `mcp` |
| `remove_portal_domain` | Remove portal domain | manageOrg | `mcp` |
| `remove_portal_logo` ✱ | Remove the portal's own logo | manageOrg | `mcp` |
| `remove_slack` ✱ | Remove the Slack app | manageOrg | `mcp` |
| `remove_teams_app` ✱ | Remove the Microsoft Teams app | manageOrg | `mcp` |
| `rename_knowledge_connector` | Rename a knowledge connector | manageOrg | `mcp` |
| `rename_organisation` | Rename the organisation | manageOrg | `mcp` |
| `request_organisation_addon` ✱ | Ask for an add-on | manageFinance | `mcp` |
| `reread_knowledge_document` | Read a knowledge document again | manageOrg | `mcp` |
| `retention_settings` | Retention settings and cleanup history | manageOrg | `mcp` |
| `retry_webhook` | Replay webhook event | manageOrg | `mcp` |
| `revoke_badge` | Revoke a badge | manageOrg | `mcp` |
| `revoke_machine_client` | Revoke machine client | manageOrg | `mcp` |
| `rotate_encryption_key` | Rotate the encryption key | manageOrg | `mcp` |
| `rotate_webhook_secret` | Rotate webhook secret | manageOrg | `mcp` |
| `run_retention` ✱ | Run confirmed retention rules | manageOrg | `mcp` |
| `save_ai_routing` | Order AI providers per task | manageOrg | `mcp` |
| `save_contract_details` | Save the details for the organisation's contracts | manageOrg | `mcp` |
| `save_course_request_settings` ✱ | Change course order settings | manageOrg | `mcp` |
| `save_lab_environment_settings` | Set what lab environments may use | manageOrg | `mcp` |
| `save_marketplace_seller` | Save seller data | manageFinance | `mcp` |
| `save_mollie_own_options` | Klarna on the own Mollie account | manageFinance | `mcp` |
| `save_organisation_tax_rates` | Set own tax rates | manageFinance | `mcp` |
| `save_outlook_calendar` | Write dates to Outlook | manageOrg | `mcp` |
| `save_portal_branding` | Save portal branding | manageOrg | `mcp` |
| `save_retention` ✱ | Confirm retention settings | manageOrg | `mcp` |
| `save_teams_app` | Set up the Microsoft Teams app | manageOrg | `mcp` |
| `scim_setup` | SCIM provisioning | manageOrg | `mcp` |
| `search_company_knowledge` | Search the organisation's knowledge | teach | `mcp` |
| `set_agent_rule` ✱ | Set the rule for AI agents | manageOrg | `mcp` |
| `set_ai_for_learners` ✱ | AI for learners on or off | manageOrg | `mcp` |
| `set_default_delivery` | Set the default channel for notices | manageOrg | `mcp` |
| `set_knowledge_document_handling` ✱ | Set how a knowledge document is handled | manageOrg | `mcp` |
| `set_knowledge_for_learners` | Knowledge for learners on or off | manageOrg | `mcp` |
| `set_knowledge_sources` | Switch knowledge sources on or off | manageOrg | `mcp` |
| `set_live_recording_period` ✱ | Set how long live session recordings are kept | manageOrg | `mcp` |
| `set_organisation_course_design` | Choose the organisation's course design | manageOrg | `mcp` |
| `set_slack_delivery_default` | Default channel (Slack page) | manageOrg | `mcp` |
| `set_trainer_knowledge_scope` | Set what a trainer may see of the knowledge | manageOrg | `mcp` |
| `set_voice_minutes` ✱ | Set speaking minutes per person | manageOrg | `mcp` |
| `shut_out_knowledge_connector` ✱ | Shut out a knowledge connector | manageOrg | `mcp` |
| `slack_installation` | Slack app | manageOrg | `mcp` |
| `sync_knowledge_source` | Sync a knowledge source now | manageOrg | `mcp` |
| `sync_organisation_addons` | Refresh add-on purchases from Stripe | manageFinance | `mcp` |
| `teams_app` | Microsoft Teams app | manageOrg | `mcp` |
| `teams_app_package` | The Microsoft Teams app package | manageOrg | `mcp` |
| `test_company_sign_in` | Start company sign-in test | manageOrg | `mcp` |
| `test_knowledge_connector` | Test a knowledge connector | manageOrg | `mcp` |
| `test_outlook_calendar` | Test the Outlook calendar | manageOrg | `mcp` |
| `test_slack` | Test the Slack app | manageOrg | `mcp` |
| `test_teams_app` | Test the Microsoft Teams app | manageOrg | `mcp` |
| `test_webhook` | Test webhook | manageOrg | `mcp` |
| `update_ai_connection` | Change an AI provider | manageOrg | `mcp` |
| `update_company_sign_in` | Update company sign-in | manageOrg | `mcp` |
| `update_knowledge_access_area` | Change a knowledge access area | manageOrg | `mcp` |
| `update_knowledge_source` | Change a knowledge source | manageOrg | `mcp` |
| `update_knowledge_topic` | Change a knowledge topic | manageOrg | `mcp` |
| `update_learning_tool` | Update learning tool | manageOrg | `mcp` |
| `update_webhook` | Update webhook | manageOrg | `mcp` |
| `upload_organisation_logo` | Upload the organisation's logo | manageOrg | `mcp` |
| `upload_portal_logo` | Upload the portal's own logo | manageOrg | `mcp` |
| `verify_activity_log` | Verify the activity log | manageOrg | `mcp` |
| `verify_company_sign_in_domain` | Verify company sign-in domain | manageOrg | `mcp` |
| `verify_portal_domain` | Verify portal domain | manageOrg | `mcp` |
| `voice_minutes` | Speaking minutes per person | manageOrg | `mcp` |
| `webhook_deliveries` | Webhook delivery history | manageOrg | `mcp` |

## finance (29)

Finances: plan and usage, payments, vouchers, learner bookings.

| Tool | What it does | Who | Scope |
|---|---|---|---|
| `all_mentoring_packages` | Every mentor's packages | manageFinance | `mcp` |
| `buy_organisation_plan` ✱ | Buy a plan | manageFinance | `mcp` |
| `cancel_organisation_plan` ✱ | Cancel the plan | manageFinance | `mcp` |
| `change_organisation_plan` ✱ | Change the plan | manageFinance | `mcp` |
| `choose_own_provider` ✱ | Provider on the own account | manageFinance | `mcp` |
| `choose_payment_route` ✱ | How the organisation sells | manageFinance | `mcp` |
| `create_voucher` | Create a voucher | manageFinance | `mcp` |
| `delete_voucher` ✱ | Delete a voucher | manageFinance | `mcp` |
| `disconnect_own_adyen` ✱ | Forget the own Adyen account | manageFinance | `mcp` |
| `disconnect_own_viva` ✱ | Forget the own Viva account | manageFinance | `mcp` |
| `disconnect_payments` ✱ | Disconnect Stripe | manageFinance | `mcp` |
| `get_learner` | A learner | manageOrg, manageFinance | `mcp` |
| `learner_stats` | Learner statistics | manageOrg, manageFinance | `mcp` |
| `list_learners` | Learners | manageOrg, manageFinance | `mcp` |
| `list_orders` | List sales | manageFinance | `mcp` |
| `list_vouchers` | Vouchers | manageFinance | `mcp` |
| `organisation_billing_portal` | Stripe billing portal | manageFinance | `mcp` |
| `organisation_plan` | Plan and usage | manageFinance | `mcp` |
| `own_adyen` | Own Adyen account | manageFinance | `mcp` |
| `own_viva` | Own Viva account | manageFinance | `mcp` |
| `payment_settings` | Online payment settings | manageFinance | `mcp` |
| `redeem_plan_voucher` | Enter a voucher on the plan | manageFinance | `mcp` |
| `resume_organisation_plan` ✱ | Keep the plan | manageFinance | `mcp` |
| `save_invoice_payment` | Payment on invoice | manageFinance | `mcp` |
| `save_own_adyen_options` | Klarna on the own Adyen account | manageFinance | `mcp` |
| `save_own_viva_options` | Klarna on the own Viva account | manageFinance | `mcp` |
| `save_payment_options` | Payment options | manageFinance | `mcp` |
| `sync_organisation_plan` | Refresh the plan from Stripe | manageFinance | `mcp` |
| `withdraw_organisation_plan_change` ✱ | Withdraw the planned plan change | manageFinance | `mcp` |
