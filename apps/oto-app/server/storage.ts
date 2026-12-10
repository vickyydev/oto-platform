import { writeBeoHosts } from "./lib/beoSupportingHosts";
import type { BeoHostPerson } from "@shared/beoSupportingHosts";
import { attendanceChanged } from "./attendance-updates";
import { assertScheduleSnapshotScope, assertScheduleWriteScope, ScheduleScopeError, scheduleParkPredicate } from "./schedule-scope";
import {
        users,
        advisorAccountantGrants,
        type User,
        type InsertUser,
        type UserWithBranchAccess,
        userBranchAccess,
        type UserBranchAccess,
        type InsertUserBranchAccess as _InsertUserBranchAccess,
        people,
        type Person,
        type InsertPerson,
        type PersonWithAccess,
        accessPolicies,
        type AccessPolicy,
        type InsertAccessPolicy,
        type UpdateAccessPolicy,
        userModuleOverrides,
        type UserModuleOverride,
        type InsertUserModuleOverride,
        operators,
        type Operator,
        type InsertOperator,
        branches,
        type Branch,
        type InsertBranch,
        templates,
        type Template,
        type InsertTemplate,
        templateAssignments,
        type TemplateAssignment,
        type InsertTemplateAssignment,
        employees,
        type Employee,
        type InsertEmployee,
        type EmployeeWithAccess,
        type AccessSummary,
        employeeChanges,
        type EmployeeChange,
        type InsertEmployeeChange,
        contractInstances,
        type ContractInstance,
        type InsertContractInstance,
        settings,
        type Setting,
        type InsertSetting as _InsertSetting,
        activityLog,
        type ActivityLog,
        type InsertActivityLog,
        type ActivityType,
        attentionItems,
        type AttentionItem,
        type InsertAttentionItem,
        type AttentionType,
        employeeDocuments,
        type EmployeeDocument,
        type InsertEmployeeDocument,
        policyDocuments,
        type PolicyDocument,
        type InsertPolicyDocument,
        employeeOffboarding,
        type EmployeeOffboarding,
        type InsertEmployeeOffboarding,
        employeeLetters,
        type EmployeeLetter,
        type InsertEmployeeLetter,
        assetCatalog,
        type AssetCatalog,
        type InsertAssetCatalog,
        employeeAssets,
        type EmployeeAsset,
        type InsertEmployeeAsset,
        offboardingChecklist,
        type OffboardingChecklist,
        type InsertOffboardingChecklist,
        kioskDevices,
        type KioskDevice,
        type InsertKioskDevice,
        enrollmentSessions,
        type EnrollmentSession,
        type InsertEnrollmentSession,
        timeEvents,
        type TimeEvent,
        type InsertTimeEvent,
        timeEntries,
        type TimeEntry,
        type InsertTimeEntry,
        timekeepingIssues,
        type TimekeepingIssue,
        type InsertTimekeepingIssue,
        kioskAuthAttempts,
        type KioskAuthAttempt,
        type InsertKioskAuthAttempt,
        departments,
        type Department,
        type InsertDepartment,
        roles,
        type Role,
        type InsertRole,
        roleDepartmentMap,
        type RoleDepartmentMap,
        type InsertRoleDepartmentMap,
        employeeRoles,
        type EmployeeRole,
        type InsertEmployeeRole as _InsertEmployeeRole,
        departmentBranchAssignments,
        type DepartmentBranchAssignment,
        type InsertDepartmentBranchAssignment as _InsertDepartmentBranchAssignment,
        roleBranchAssignments,
        type RoleBranchAssignment as _RoleBranchAssignment,
        type InsertRoleBranchAssignment as _InsertRoleBranchAssignment,
        type DepartmentWithBranches,
        type RoleWithBranches,
        shifts,
        type Shift,
        type InsertShift,
        type ShiftWithDetails,
        shiftRequiredRoles,
        type ShiftRequiredRole,
        type InsertShiftRequiredRole as _InsertShiftRequiredRole,
        employeeTimeOff,
        type EmployeeTimeOff,
        type InsertEmployeeTimeOff,
        coverageRules,
        type CoverageRule,
        type InsertCoverageRule,
        employeePresence,
        type EmployeePresence,
        type InsertEmployeePresence,
        scheduleWeekPlans,
        type ScheduleWeekPlan,
        type InsertScheduleWeekPlan as _InsertScheduleWeekPlan,
        type ScheduleWeekPlanWithDetails,
        scheduleShiftRows,
        type ScheduleShiftRow,
        type InsertScheduleShiftRow,
        type ScheduleShiftRowWithDetails,
        scheduleShiftRowRoles,
        type ScheduleShiftRowRole as _ScheduleShiftRowRole,
        type InsertScheduleShiftRowRole as _InsertScheduleShiftRowRole,
        scheduleAssignments,
        type ScheduleAssignment,
        type InsertScheduleAssignment,
        scheduleShiftBreaks,
        type ScheduleShiftBreak as _ScheduleShiftBreak,
        casualWorkers,
        type CasualWorker as _CasualWorker,
        type InsertCasualWorker as _InsertCasualWorker,
        scheduleTemplates,
        type ScheduleTemplate,
        type InsertScheduleTemplate,
        type ScheduleTemplateWithDetails,
        scheduleTemplateRows,
        type ScheduleTemplateRow as _ScheduleTemplateRow,
        type InsertScheduleTemplateRow as _InsertScheduleTemplateRow,
        scheduleTemplateRowRoles,
        type ScheduleTemplateRowRole as _ScheduleTemplateRowRole,
        type InsertScheduleTemplateRowRole as _InsertScheduleTemplateRowRole,
        scheduleTemplateAssignments,
        type ScheduleTemplateAssignment as _ScheduleTemplateAssignment,
        type InsertScheduleTemplateAssignment,
        shiftGroups,
        type ShiftGroup,
        type InsertShiftGroup,
        scheduleTemplateTimeOff,
        type ScheduleTemplateTimeOff as _ScheduleTemplateTimeOff,
        type InsertScheduleTemplateTimeOff,
        scheduleTemplateDutyBlocks,
        type InsertScheduleTemplateDutyBlock,
        scheduleAuditLog,
        branchEvents,
        type BranchEvent,
        type InsertBranchEvent,
        leavePolicies,
        type LeavePolicy,
        type InsertLeavePolicy,
        type LeaveBalance,
        type SickLeaveBalance,
        publicHolidays,
        type PublicHoliday,
        type InsertPublicHoliday,
        coreEvents,
        type Event,
        type InsertEvent,
        studioEventDetails,
        type StudioEventDetails,
        type InsertStudioEventDetails,
        studioEventTasks,
        type StudioEventTask,
        type InsertStudioEventTask,
        studioEventInfoBlocks,
        type StudioEventInfoBlock,
        type InsertStudioEventInfoBlock,
        studioEventBookings,
        type StudioEventBooking,
        type InsertStudioEventBooking,
        studioEventFormSchema,
        type StudioEventFormSchema,
        type InsertStudioEventFormSchema,
        dropoffForms,
        type DropoffForm,
        type InsertDropoffForm,
        dropoffFormVersions,
        type DropoffFormVersion,
        type InsertDropoffFormVersion,
        i18nTranslations,
        type I18nTranslation,
        type InsertI18nTranslation,
        translationJobs,
        type TranslationJob,
        type InsertTranslationJob,
        sopArticles,
        type SopArticle,
        type InsertSopArticle,
        kbArticles,
        type KbArticle,
        type InsertKbArticle,
        kbArticleVersions,
        type KbArticleVersion,
        type InsertKbArticleVersion as _InsertKbArticleVersion,
        knowledgeFiles,
        type KnowledgeFile,
        type InsertKnowledgeFile,
        knowledgeChunks,
        type KnowledgeChunk,
        type InsertKnowledgeChunk,
        askOtoThreads,
        type AskOtoThread,
        type InsertAskOtoThread,
        askOtoMessages,
        type AskOtoMessage,
        type InsertAskOtoMessage,
        fixReports,
        type FixReport,
        type InsertFixReport,
        fixComments,
        type FixComment,
        type InsertFixComment,
        fixSupplierTokens,
        type FixSupplierToken,
        type InsertFixSupplierToken,
        locations,
        trainingModules,
        type TrainingModule,
        type InsertTrainingModule,
        tasks,
        checklistTemplates,
        checklistTemplateItems,
        // Payroll module
        payrollPeriods,
        type PayrollPeriod,
        type InsertPayrollPeriod,
        type PayrollPeriodWithRuns,
        payrollRuns,
        type PayrollRun,
        type InsertPayrollRun,
        type PayrollRunWithDetails,
        employeePayrollProfiles,
        type EmployeePayrollProfile,
        type InsertEmployeePayrollProfile,
        timeAdjustments,
        type TimeAdjustment,
        type InsertTimeAdjustment,
        payrollDayReconciliations,
        type PayrollDayReconciliation,
        type InsertPayrollDayReconciliation,
        payrollExceptions,
        type PayrollException,
        type InsertPayrollException,
        type PayrollExceptionWithDetails,
        payrollExceptionApprovals,
        type PayrollExceptionApproval,
        type InsertPayrollExceptionApproval,
        payrollLineItems,
        type PayrollLineItem,
        type InsertPayrollLineItem,
        payrollEmployeeSummaries,
        type PayrollEmployeeSummary,
        type InsertPayrollEmployeeSummary,
        payslips,
        type Payslip,
        type InsertPayslip,
        salaryAdvances,
        type SalaryAdvance,
        type InsertSalaryAdvance,
        salaryAdvanceRepayments,
        type SalaryAdvanceRepayment,
        type InsertSalaryAdvanceRepayment,
        statutoryRuleSets,
        type StatutoryRuleSet,
        type InsertStatutoryRuleSet,
        statutoryCalculationResults,
        type StatutoryCalculationResult,
        type InsertStatutoryCalculationResult,
        payrollPolicySettings,
        type PayrollPolicySettings,
        type InsertPayrollPolicySettings,
        accessItems,
        type AccessItem,
        type InsertAccessItem,
        accessViewLogs,
        type AccessViewLog,
        type InsertAccessViewLog,
        dutyTypes,
        type DutyType,
        type InsertDutyType,
        dutyBlocks,
        type DutyBlock,
        type InsertDutyBlock,
        /**
         * `tenants` was missing from this list while two statements below
         * already referenced it, so `setUserBranchAccess`'s own default-tenant
         * fallback was a ReferenceError waiting for a caller with no branch
         * access and no branches — the same state that produced "Tenant ID not
         * found". Importing it makes that path run as written.
         */
        tenants,
        DEFAULT_TENANT_SLUG,
        employeeEngagements,
        type EmployeeEngagement,
} from "@shared/schema";
import { db } from "./db";
import { placementOn } from "./lib/engagementDates";
import { employeeDynamicLeaveBalances, listTenantLeaveTypes } from "./leave-types";
import {
        eq,
        desc,
        or,
        inArray,
        notInArray,
        gte,
        lte,
        lt,
        gt,
        ne,
        and,
        sql,
        exists,
        ilike,
        isNull,
        isNotNull,
} from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import session from "express-session";
import connectPg from "connect-pg-simple";
import { pool } from "./db";
import { getNextBirthdayBranchColor } from "@shared/event-colors";
import {
        SETTINGS_KEY_HELD_REFUSAL,
        SETTINGS_NO_PARK_GROUP_REFUSAL,
        SettingsWriteRefusedError,
        settingsReadRank,
        settingsWritableBy,
} from "./lib/parkGroupSettings";
import { shiftRowEffectiveOn } from "./lib/shiftRowEffectiveOn";
import { retiredShiftEndDate } from "./lib/shiftGroupRequired";
import { noteScheduleUpdate, noteScheduleWrites, type ScheduleWriteLog } from "./lib/scheduleWriteLog";
import { setChecklistAssignees, withChecklistAssignees } from "./core/checklistAssignees";
import { currentViewAs } from "./lib/logger";
import { scheduleAuditViewAs, viewAsMetadata } from "./lib/platformSession";

/**
 * The database, or a transaction on it: the storage methods an offboarding
 * runs take one (S2-17b round 6, H16), so the whole offboarding is one
 * transaction and a failure part way leaves nothing behind. Left out, they
 * write as they always did.
 */
export type DbExecutor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

/** A setting as a caller saves it: the park group is passed beside it, never in it. */
export type SettingInput = { key: string; value: string };

const PostgresSessionStore = connectPg(session);

/** The slug-`default` park group's id once read (`getDefaultParkGroupId`). */
let defaultParkGroupCache: string | null = null;

// Type for studio event tasks returned for Today view
export interface StudioEventTaskForToday {
        id: string;
        eventId: string;
        title: string;
        description: string | null;
        dueTime: string | null;
        departmentId: string | null;
        requiresPhotoEvidence: boolean;
        requiresQuestionsAnswered: boolean;
        completed: boolean;
        displayOrder: number;
        eventTitle: string;
        eventStartTime: string | null;
}

export interface IStorage {
        sessionStore: session.Store;

        // User management
        getUser(id: string): Promise<User | undefined>;
        getUserByEmail(email: string): Promise<User | undefined>;
        getUserByPhoneE164(phoneE164: string): Promise<User | undefined>;
        // Who this platform account is in this app. The only lookup the
        // launcher hand-off is allowed to make: matching on name or email
        // instead is how one person ends up inside another's record.
        getUserByPlatformUserId(platformUserId: string): Promise<User | undefined>;
        getUserWithBranchAccess(
                id: string,
                trustedTenant?: { tenantId: string },
        ): Promise<UserWithBranchAccess | undefined>;
        getUsers(): Promise<User[]>;
        getUsersWithBranchAccess(): Promise<UserWithBranchAccess[]>;
        createUser(user: InsertUser, tenantId?: string): Promise<User>;
        updateUser(id: string, user: Partial<InsertUser>): Promise<User>;
        updateUserLastLogin(id: string): Promise<void>;
        updateUserPassword(id: string, passwordHash: string): Promise<void>;
        resetUserPassword(
                id: string,
                passwordHash: string,
                adminId: string,
        ): Promise<void>;
        // No deleteUser here (S2-17b round 1): every door that deletes a user
        // goes through deleteManagedUser in server/lib/userDeletion.ts, which
        // refuses a platform-linked or still-referenced user in one transaction.

        // Utility for activity logging
        logActivity(log: ActivityLogInput): Promise<ActivityLog>;

        // User branch access
        getUserBranchAccess(userId: string): Promise<UserBranchAccess[]>;
        setUserBranchAccess(
                userId: string,
                accessScope: "all_branches" | "selected_branches",
                branchIds?: string[],
                tenantId?: string,
        ): Promise<void>;

        // People management (identity anchor)
        getPeople(): Promise<Person[]>;
        getPerson(id: string): Promise<Person | undefined>;
        getPersonByEmail(email: string): Promise<Person | undefined>;
        getPersonWithAccess(id: string): Promise<PersonWithAccess | undefined>;
        createPerson(person: InsertPerson): Promise<Person>;
        updatePerson(id: string, person: Partial<InsertPerson>): Promise<Person>;
        deletePerson(id: string): Promise<void>;
        checkPinFingerprintExists(
                fingerprint: string,
                excludePersonId?: string,
        ): Promise<boolean>;
        setPersonPin(
                personId: string,
                pinHash: string,
                pinFingerprint: string,
        ): Promise<void>;

        // Access policies
        getAccessPolicy(personId: string): Promise<AccessPolicy | undefined>;
        createAccessPolicy(policy: InsertAccessPolicy): Promise<AccessPolicy>;
        updateAccessPolicy(
                personId: string,
                policy: UpdateAccessPolicy,
        ): Promise<AccessPolicy>;
        deleteAccessPolicy(personId: string): Promise<void>;

        // Module overrides
        getModuleOverrides(userId: string, tenantId: string): Promise<UserModuleOverride[]>;
        getModuleOverridesByTenant(tenantId: string): Promise<UserModuleOverride[]>;
        setModuleOverrides(
                userId: string,
                tenantId: string,
                overrides: Omit<InsertUserModuleOverride, "tenantId" | "userId">[],
                updatedBy: string,
        ): Promise<UserModuleOverride[]>;
        deleteModuleOverrides(userId: string, tenantId?: string): Promise<void>;

        getBranches(): Promise<Branch[]>;
        getBranch(id: string): Promise<Branch | undefined>;
        createBranch(branch: InsertBranch, grantToUserId?: string): Promise<Branch>;
        updateBranch(
                id: string,
                branch: Partial<InsertBranch> & {
                        coreBranchId?: string | null;
                        coreSyncStatus?: "PENDING" | "SUCCESS" | "FAILED" | "APP_ONLY" | null;
                        coreSyncedAt?: Date | null;
                        coreSyncError?: string | null;
                },
        ): Promise<Branch>;
        deleteBranch(id: string): Promise<void>;

        // Operators management
        getOperators(): Promise<Operator[]>;
        getOperator(id: string): Promise<Operator | undefined>;
        createOperator(operator: InsertOperator): Promise<Operator>;
        updateOperator(
                id: string,
                operator: Partial<InsertOperator>,
        ): Promise<Operator>;
        deleteOperator(id: string): Promise<void>;
        getBranchesByOperator(operatorId: string): Promise<Branch[]>;
        assignBranchesToOperator(
                operatorId: string | null,
                branchIds: string[],
        ): Promise<void>;
        getUsersByOperator(operatorId: string): Promise<User[]>;
        assignUsersToOperator(
                operatorId: string | null,
                userIds: string[],
        ): Promise<void>;

        // Templates are each park group's own (S2-17b round 6, migration 0008).
        getTemplates(tenantId: string): Promise<Template[]>;
        getTemplatesWithAssignments(tenantId: string): Promise<
                { template: Template; assignments: TemplateAssignment[] }[]
        >;
        getTemplatesForBranch(tenantId: string, branchId?: string): Promise<Template[]>;
        getTemplate(id: string): Promise<Template | undefined>;
        getTemplateInParkGroup(id: string, tenantId: string): Promise<Template | undefined>;
        createTemplate(template: InsertTemplate): Promise<Template>;
        updateTemplate(
                id: string,
                template: Partial<InsertTemplate>,
        ): Promise<Template>;
        forkTemplate(
                id: string,
                forBranchId: string,
                userId: string,
        ): Promise<Template>;
        deleteTemplate(id: string): Promise<void>;
        countActiveTemplates(tenantId: string): Promise<number>;

        getTemplateAssignments(
                templateId?: string,
                branchId?: string,
                tenantId?: string,
        ): Promise<TemplateAssignment[]>;
        createTemplateAssignment(
                assignment: InsertTemplateAssignment,
        ): Promise<TemplateAssignment>;
        deleteTemplateAssignment(
                templateId: string,
                branchId: string,
        ): Promise<void>;

        getEmployees(): Promise<Employee[]>;
        getEmployeesWithAccess(): Promise<EmployeeWithAccess[]>;
        getEmployee(id: string): Promise<Employee | undefined>;
        // The same read, confined to one tenant. An unauthenticated surface --
        // the kiosks -- uses this: an employee id is not a secret, and a park's
        // device may only read the people that park employs.
        getEmployeeInTenant(
                id: string,
                tenantId: string,
        ): Promise<Employee | undefined>;
        getEmployeeByUserId(userId: string): Promise<Employee | undefined>;
        getEmployeesByPersonId(personId: string): Promise<Employee[]>;
        getEmployeesTransferredFromBranch(
                branchId: string,
                afterDate: string,
        ): Promise<Employee[]>;
        getEmployeePendingTransfer(
                employeeId: string,
        ): Promise<{
                oldBranchId: string;
                newBranchId: string;
                effectiveDate: string;
        } | null>;
        createEmployee(employee: InsertEmployee): Promise<Employee>;
        updateEmployee(
                id: string,
                employee: Partial<InsertEmployee>,
        ): Promise<Employee>;
        // The order written to one park group's employees only (round 6's
        // re-review, F6): another park group's id is skipped as a missing id
        // is, its place in the list kept.
        reorderEmployees(orderedIds: string[], tenantId: string): Promise<void>;

        getContracts(): Promise<ContractInstance[]>;
        getContractsForEmployee(employeeId: string): Promise<ContractInstance[]>;
        getActiveContractForEmployee(
                employeeId: string,
        ): Promise<ContractInstance | undefined>;
        getContract(id: string): Promise<ContractInstance | undefined>;
        getContractBySigningToken(
                token: string,
        ): Promise<ContractInstance | undefined>;
        createContract(contract: InsertContractInstance): Promise<ContractInstance>;
        updateContract(
                id: string,
                contract: Partial<ContractInstance>,
        ): Promise<ContractInstance>;
        deleteContract(id: string, executor?: DbExecutor): Promise<void>;
        archiveContract(id: string): Promise<ContractInstance>;
        supersedeActiveContract(
                employeeId: string,
                newActiveContractId: string,
        ): Promise<void>;

        getEmployeeChanges(employeeId: string): Promise<EmployeeChange[]>;
        createEmployeeChange(change: InsertEmployeeChange): Promise<EmployeeChange>;
        updateEmployeeChange(
                id: string,
                change: Partial<EmployeeChange>,
        ): Promise<EmployeeChange>;

        // Per park group (S2-17b rounds 4a and 4b): see server/lib/parkGroupSettings.ts.
        getDefaultParkGroupId(): Promise<string | null>;
        getSettings(tenantId: string | null): Promise<Setting[]>;
        getSetting(key: string, tenantId: string | null): Promise<Setting | undefined>;
        upsertSetting(setting: SettingInput, tenantId: string | null): Promise<Setting>;
        upsertSettings(settings: SettingInput[], tenantId: string | null): Promise<Setting[]>;
        getOwnSettingValue(key: string, tenantId: string): Promise<string | null>;
        changeOwnSetting(key: string, tenantId: string, change: (stored: string | null) => string, then?: (tx: DbExecutor, stored: string | null, value: string) => Promise<void>): Promise<string>;

        getActivityLogs(options?: {
                branchId?: string;
                branchIds?: string[];
                parkGroup?: ActivityParkGroup;
                employeeId?: string;
                contractInstanceId?: string;
                types?: ActivityType[];
                withheldTypes?: readonly ActivityType[];
                limit?: number;
                offset?: number;
                dateFrom?: Date;
                dateTo?: Date;
                search?: string;
        }): Promise<ActivityLog[]>;
        getActivityLogCount(options?: {
                branchId?: string;
                branchIds?: string[];
                parkGroup?: ActivityParkGroup;
                employeeId?: string;
                contractInstanceId?: string;
                types?: ActivityType[];
                withheldTypes?: readonly ActivityType[];
                dateFrom?: Date;
                dateTo?: Date;
                search?: string;
        }): Promise<number>;
        getActivitySummary(options?: {
                branchId?: string;
                branchIds?: string[];
                parkGroup?: ActivityParkGroup;
                sinceDays?: number;
                withheldTypes?: readonly ActivityType[];
        }): Promise<Record<string, number>>;
        createActivityLog(log: ActivityLogInput): Promise<ActivityLog>;

        getAttentionItems(options?: {
                branchId?: string;
                scope?: AttentionReadScope;
                /** One park group's items only (the engine's own reads). */
                tenantId?: string;
                types?: AttentionType[];
                resolved?: boolean;
                limit?: number;
        }): Promise<AttentionItem[]>;
        getAttentionItemCounts(
                branchId?: string,
                scope?: AttentionReadScope,
        ): Promise<{ total: number; high: number; medium: number; low: number }>;
        createAttentionItem(item: InsertAttentionItem): Promise<AttentionItem>;
        resolveAttentionItem(
                id: string,
                userId: string,
                permanent?: boolean,
                tenantId?: string,
        ): Promise<AttentionItem | undefined>;
        deleteAttentionItemsByType(
                type: AttentionType,
                employeeId?: string,
        ): Promise<void>;

        getEmployeeDocuments(employeeId: string): Promise<EmployeeDocument[]>;
        getEmployeeDocument(id: string): Promise<EmployeeDocument | undefined>;
        getEmployeeDocumentsByType(
                employeeId: string,
                docType: string,
        ): Promise<EmployeeDocument[]>;
        createEmployeeDocument(
                doc: InsertEmployeeDocument,
        ): Promise<EmployeeDocument>;
        deleteEmployeeDocument(id: string): Promise<void>;

        // Policy documents: each park group's own (S2-17b round 6, migration 0008)
        getPolicyDocuments(tenantId: string): Promise<PolicyDocument[]>;
        getPolicyDocument(id: string): Promise<PolicyDocument | undefined>;
        getPolicyDocumentInParkGroup(id: string, tenantId: string): Promise<PolicyDocument | undefined>;
        getLatestPublishedPolicy(tenantId: string): Promise<PolicyDocument | undefined>;
        createPolicyDocument(policy: InsertPolicyDocument): Promise<PolicyDocument>;
        updatePolicyDocument(
                id: string,
                policy: Partial<InsertPolicyDocument>,
        ): Promise<PolicyDocument>;
        publishPolicyDocument(id: string, userId: string): Promise<PolicyDocument>;
        archivePolicyDocument(id: string, userId: string): Promise<PolicyDocument>;

        // Employee offboarding
        getEmployeeOffboarding(
                employeeId: string,
        ): Promise<EmployeeOffboarding | undefined>;
        getOffboardingById(id: string): Promise<EmployeeOffboarding | undefined>;
        createEmployeeOffboarding(
                offboarding: InsertEmployeeOffboarding,
        ): Promise<EmployeeOffboarding>;
        updateEmployeeOffboarding(
                id: string,
                offboarding: Partial<InsertEmployeeOffboarding>,
        ): Promise<EmployeeOffboarding>;

        // Offboarding checklist
        getOffboardingChecklist(
                offboardingId: string,
        ): Promise<OffboardingChecklist[]>;
        createOffboardingChecklistItem(
                item: InsertOffboardingChecklist,
        ): Promise<OffboardingChecklist>;
        updateOffboardingChecklistItem(
                id: string,
                updates: Partial<OffboardingChecklist>,
        ): Promise<OffboardingChecklist>;
        deleteOffboardingChecklistItem(id: string): Promise<void>;

        // Employee letters (resignation/termination)
        getEmployeeLetters(employeeId: string): Promise<EmployeeLetter[]>;
        getEmployeeLetter(id: string): Promise<EmployeeLetter | undefined>;
        getEmployeeLetterByToken(
                token: string,
        ): Promise<EmployeeLetter | undefined>;
        getUnsignedLettersCount(tenantId: string, branchId?: string): Promise<number>;
        createEmployeeLetter(letter: InsertEmployeeLetter): Promise<EmployeeLetter>;
        updateEmployeeLetter(
                id: string,
                letter: Partial<EmployeeLetter>,
        ): Promise<EmployeeLetter>;

        // Asset catalog: each park group's own (S2-17b round 6, migration 0008)
        getAssetCatalog(tenantId: string): Promise<AssetCatalog[]>;
        getAssetCatalogItem(id: string): Promise<AssetCatalog | undefined>;
        getAssetCatalogItemInParkGroup(id: string, tenantId: string): Promise<AssetCatalog | undefined>;
        createAssetCatalogItem(item: InsertAssetCatalog): Promise<AssetCatalog>;
        updateAssetCatalogItem(
                id: string,
                item: Partial<InsertAssetCatalog>,
        ): Promise<AssetCatalog>;
        deleteAssetCatalogItem(id: string): Promise<void>;

        // Employee assets
        getEmployeeAssets(employeeId: string): Promise<EmployeeAsset[]>;
        getEmployeeAsset(id: string): Promise<EmployeeAsset | undefined>;
        createEmployeeAsset(asset: InsertEmployeeAsset): Promise<EmployeeAsset>;
        updateEmployeeAsset(
                id: string,
                asset: Partial<EmployeeAsset>,
        ): Promise<EmployeeAsset>;
        returnEmployeeAsset(
                id: string,
                returnedBy: string,
                returnNotes?: string,
        ): Promise<EmployeeAsset>;
        getUnreturnedAssetsForEmployee(
                employeeId: string,
        ): Promise<EmployeeAsset[]>;
        getUnreturnedAssetsCount(branchId?: string): Promise<number>;
        updateAssetsExpectedReturnBy(
                employeeId: string,
                expectedReturnBy: Date,
        ): Promise<void>;

        // Employment state
        getEmployeesInLeavingState(): Promise<Employee[]>;
        updateEmployeeState(
                id: string,
                state: "ACTIVE" | "LEAVING" | "LEFT",
        ): Promise<Employee>;

        // Kiosk devices
        getKioskDevices(branchId?: string): Promise<KioskDevice[]>;
        getKioskDevice(id: string): Promise<KioskDevice | undefined>;
        getKioskDeviceBySecret(
                secretHash: string,
        ): Promise<KioskDevice | undefined>;
        createKioskDevice(device: InsertKioskDevice): Promise<KioskDevice>;
        updateKioskDevice(
                id: string,
                device: Partial<InsertKioskDevice>,
        ): Promise<KioskDevice>;
        updateKioskDeviceLastSeen(id: string): Promise<void>;
        deleteKioskDevice(id: string): Promise<void>;

        // Enrollment sessions
        getEnrollmentSession(id: string): Promise<EnrollmentSession | undefined>;
        getEnrollmentSessionByToken(
                tokenHash: string,
        ): Promise<EnrollmentSession | undefined>;
        getEnrollmentSessionsForEmployee(
                employeeId: string,
        ): Promise<EnrollmentSession[]>;
        createEnrollmentSession(
                session: InsertEnrollmentSession,
        ): Promise<EnrollmentSession>;
        markEnrollmentSessionUsed(id: string): Promise<EnrollmentSession>;

        // Time events
        getTimeEvents(options?: {
                branchId?: string;
                branchIds?: string[];
                employeeId?: string;
                dateFrom?: Date;
                dateTo?: Date;
                authMethod?: string;
                limit?: number;
                offset?: number;
        }): Promise<TimeEvent[]>;
        getTimeEventsCount(options?: {
                branchId?: string;
                branchIds?: string[];
                employeeId?: string;
                dateFrom?: Date;
                dateTo?: Date;
                authMethod?: string;
        }): Promise<number>;
        getLastTimeEvent(employeeId: string): Promise<TimeEvent | undefined>;
        getTimeEvent(id: string): Promise<TimeEvent | undefined>;
        createTimeEvent(event: InsertTimeEvent): Promise<TimeEvent>;
        updateTimeEvent(
                id: string,
                event: Partial<InsertTimeEvent>,
        ): Promise<TimeEvent>;
        deleteTimeEvent(id: string): Promise<void>;
        getEmployeePinUsageCount(employeeId: string, days: number): Promise<number>;

        // Time entries (paired clock in/out)
        getTimeEntries(options?: {
                branchId?: string;
                branchIds?: string[];
                employeeId?: string;
                dateFrom?: string;
                dateTo?: string;
                status?: string;
                limit?: number;
                offset?: number;
        }): Promise<TimeEntry[]>;
        getTimeEntry(id: string): Promise<TimeEntry | undefined>;
        getOpenTimeEntry(
                employeeId: string,
                shiftDate: string,
        ): Promise<TimeEntry | undefined>;
        createTimeEntry(entry: InsertTimeEntry): Promise<TimeEntry>;
        updateTimeEntry(
                id: string,
                entry: Partial<InsertTimeEntry>,
        ): Promise<TimeEntry>;
        deleteTimeEntry(id: string): Promise<void>;

        // Timekeeping issues
        getTimekeepingIssues(options?: {
                branchId?: string;
                branchIds?: string[];
                employeeId?: string;
                dateFrom?: string;
                dateTo?: string;
                status?: string;
                issueType?: string;
                limit?: number;
                offset?: number;
        }): Promise<TimekeepingIssue[]>;
        getTimekeepingIssuesCount(options?: {
                branchId?: string;
                branchIds?: string[];
                status?: string;
                dateFrom?: string;
                dateTo?: string;
        }): Promise<number>;
        getTimekeepingIssue(id: string): Promise<TimekeepingIssue | undefined>;
        createTimekeepingIssue(
                issue: InsertTimekeepingIssue,
        ): Promise<TimekeepingIssue>;
        updateTimekeepingIssue(
                id: string,
                issue: Partial<InsertTimekeepingIssue>,
        ): Promise<TimekeepingIssue>;
        resolveTimekeepingIssue(
                id: string,
                resolvedBy: string,
                resolutionNote?: string,
        ): Promise<TimekeepingIssue>;

        // Kiosk auth attempts
        createKioskAuthAttempt(
                attempt: InsertKioskAuthAttempt,
        ): Promise<KioskAuthAttempt>;
        getKioskAuthAttempts(options?: {
                branchId?: string;
                employeeId?: string;
                sessionId?: string;
                limit?: number;
        }): Promise<KioskAuthAttempt[]>;

        // Employee schedule helpers
        getEmployeeScheduledShift(
                employeeId: string,
                date: string,
                preferredBranchId?: string,
        ): Promise<
                | {
                                assignmentId: string;
                                branchId: string;
                                branchName: string;
                                startTime: string;
                                endTime: string;
                                shiftDate: string;
                  }
                | undefined
        >;
        getEmployeeAnyScheduledShift(
                employeeId: string,
                date: string,
        ): Promise<boolean>;

        // Employee face enrollment
        updateEmployeeFaceEnrollment(
                id: string,
                faceId: string,
                status: "ENROLLED" | "SUSPENDED",
        ): Promise<Employee>;
        updateEmployeePin(id: string, pinHash: string): Promise<Employee>;
        // Deliberately no getEmployeeByPin: a PIN identifies nobody on its own.
        // Read the employee, then compare against that employee's stored digest.
        getEmployeeByPhoneE164(phoneE164: string): Promise<Employee | undefined>;
        // Phone lookup confined to one tenant, for the kiosks: a number that
        // belongs to another park must read the same as a number that belongs
        // to nobody.
        getEmployeeByPhoneE164InTenant(
                phoneE164: string,
                tenantId: string,
        ): Promise<Employee | undefined>;
        updateEmployeePhoneE164(id: string, phoneE164: string): Promise<Employee>;
        incrementEmployeePhoneFallbackUsage(id: string): Promise<void>;
        getEmployeePhoneFallbackCount(
                employeeId: string,
                days: number,
        ): Promise<number>;
        incrementEmployeePinUsage(id: string): Promise<void>;
        refreshEmployeePinUsageCount(id: string): Promise<number>;
        getEnrolledEmployees(branchId?: string): Promise<Employee[]>;
        // The candidate set a face is matched against, confined to one tenant,
        // so a kiosk never has another park's faces put in front of its matcher.
        getEnrolledEmployeesInTenant(
                tenantId: string,
                branchId?: string,
        ): Promise<Employee[]>;

        // Departments (company-wide, assigned to branches)
        getDepartments(branchId?: string): Promise<Department[]>;
        getDepartmentsWithBranches(): Promise<DepartmentWithBranches[]>;
        getDepartment(id: string): Promise<Department | undefined>;
        getDepartmentWithBranches(
                id: string,
        ): Promise<DepartmentWithBranches | undefined>;
        createDepartment(
                department: InsertDepartment,
                branchIds?: string[],
                assignedBy?: string,
        ): Promise<Department>;
        updateDepartment(
                id: string,
                department: Partial<InsertDepartment>,
        ): Promise<Department>;
        deactivateDepartment(id: string): Promise<Department>;
        reorderDepartments(orderedIds: string[]): Promise<void>;
        getEmployeeCountByDepartment(departmentId: string): Promise<number>;
        getDepartmentBranchAssignments(
                departmentId: string,
        ): Promise<DepartmentBranchAssignment[]>;
        setDepartmentBranchAssignments(
                departmentId: string,
                branchIds: string[],
                assignedBy?: string,
        ): Promise<void>;

        // Roles (company-wide)
        getRoles(): Promise<Role[]>;
        getRole(id: string): Promise<Role | undefined>;
        createRole(role: InsertRole): Promise<Role>;
        updateRole(id: string, role: Partial<InsertRole>): Promise<Role>;
        deactivateRole(id: string): Promise<Role>;
        getEmployeeCountByRole(roleId: string): Promise<number>;
        // A role's holders in one park group (round 6's re-review, F7): the
        // role is one set across park groups (Q54), its holders are not.
        getEmployeesByRole(
                roleId: string,
                tenantId: string,
        ): Promise<{ employeeId: string; roleId: string }[]>;
        setRoleEmployees(roleId: string, employeeIds: string[], tenantId: string): Promise<void>;
        getRoleWithBranches(roleId: string): Promise<RoleWithBranches | undefined>;
        setRoleBranchAssignments(
                roleId: string,
                branchIds: string[],
                assignedBy?: string,
        ): Promise<void>;

        // Role-Department mapping
        getRoleDepartmentMappings(
                roleId?: string,
                departmentId?: string,
        ): Promise<RoleDepartmentMap[]>;
        createRoleDepartmentMapping(
                mapping: InsertRoleDepartmentMap,
        ): Promise<RoleDepartmentMap>;
        deleteRoleDepartmentMapping(
                roleId: string,
                departmentId: string,
        ): Promise<void>;

        // Employee roles (multi-role assignment)
        getEmployeeRoles(
                employeeId: string,
        ): Promise<(EmployeeRole & { role: Role })[]>;
        setEmployeeRoles(employeeId: string, roleIds: string[]): Promise<void>;
        setEmployeeDepartment(
                employeeId: string,
                departmentId: string | null,
        ): Promise<Employee>;

        // ============================================
        // SCHEDULING MODULE
        // ============================================

        // Shifts
        getShifts(options: {
                branchId: string;
                dateFrom: Date;
                dateTo: Date;
                departmentId?: string;
                employeeId?: string;
                status?: "OPEN" | "ASSIGNED";
        }): Promise<ShiftWithDetails[]>;
        getShift(id: string): Promise<ShiftWithDetails | undefined>;
        getOpenShiftsStartingSoon(
                branchId: string,
                withinHours: number,
        ): Promise<Shift[]>;
        getShiftsNeedingCoverage(branchId?: string, tenantId?: string): Promise<Shift[]>;
        createShift(shift: InsertShift, requiredRoleIds: string[]): Promise<Shift>;
        updateShift(
                id: string,
                shift: Partial<InsertShift>,
                requiredRoleIds?: string[],
        ): Promise<Shift>;
        deleteShift(id: string): Promise<void>;
        unassignShiftEmployee(id: string, needsCoverage?: boolean): Promise<Shift>;
        getShiftRequiredRoles(
                shiftId: string,
        ): Promise<(ShiftRequiredRole & { role: Role })[]>;

        // Employee time off
        getEmployeeTimeOff(options: {
                branchId?: string;
                employeeId?: string;
                dateFrom?: Date;
                dateTo?: Date;
        }): Promise<EmployeeTimeOff[]>;
        getTimeOffRecord(id: string): Promise<EmployeeTimeOff | undefined>;
        getTimeOffForDateRange(
                employeeId: string,
                startDate: Date,
                endDate: Date,
        ): Promise<EmployeeTimeOff[]>;
        createEmployeeTimeOff(
                timeOff: InsertEmployeeTimeOff,
        ): Promise<EmployeeTimeOff>;
        updateEmployeeTimeOff(
                id: string,
                timeOff: Partial<InsertEmployeeTimeOff>,
        ): Promise<EmployeeTimeOff>;
        deleteEmployeeTimeOff(id: string): Promise<void>;
        deleteTimeOffByEmployeeAndDateRange(
                employeeId: string,
                branchId: string,
                startDate: string,
        ): Promise<EmployeeTimeOff[]>;

        // Coverage rules (for V2)
        getCoverageRules(branchId: string): Promise<CoverageRule[]>;
        createCoverageRule(rule: InsertCoverageRule): Promise<CoverageRule>;
        deleteCoverageRule(id: string): Promise<void>;

        // Leave policies: each park group's own, its reads falling back to the
        // default park group's company-wide one (S2-17b round 6, migration 0008)
        getLeavePolicies(tenantId: string, branchId?: string): Promise<LeavePolicy[]>;
        getLeavePolicyInParkGroup(id: string, tenantId: string): Promise<LeavePolicy | undefined>;
        createLeavePolicy(policy: InsertLeavePolicy): Promise<LeavePolicy>;
        updateLeavePolicy(
                id: string,
                policy: Partial<InsertLeavePolicy>,
        ): Promise<LeavePolicy>;
        deleteLeavePolicy(id: string): Promise<void>;

        // Leave balance calculation
        getEmployeeLeaveBalance(employeeId: string): Promise<LeaveBalance>;
        getBranchEmployeeLeaveBalances(branchId: string): Promise<LeaveBalance[]>;

        // Sick leave balance (the policy reads and writes are the routes' own
        // since SCRUM-560: a branch's row, else the Sick Leave type)
        getEmployeeSickLeaveBalance(
                employeeId: string,
                year?: number,
        ): Promise<SickLeaveBalance>;
        getBranchEmployeeSickLeaveBalances(
                branchId: string,
                year?: number,
        ): Promise<SickLeaveBalance[]>;

        // Public holidays
        getPublicHolidays(
                tenantId: string,
                year?: number,
        ): Promise<PublicHoliday[]>;
        createPublicHoliday(data: InsertPublicHoliday): Promise<PublicHoliday>;
        getPublicHolidayInParkGroup(id: string, tenantId: string): Promise<PublicHoliday | undefined>;
        updatePublicHoliday(
                id: string,
                data: Partial<InsertPublicHoliday>,
        ): Promise<PublicHoliday>;
        deletePublicHoliday(id: string): Promise<void>;

        // Eligibility helpers
        getEligibleEmployeesForShift(shiftId: string): Promise<Employee[]>;
        getEmployeeShiftsOnDate(employeeId: string, date: Date): Promise<Shift[]>;

        // ============================================
        // EMPLOYEE PRESENCE (Directory API)
        // ============================================
        getEmployeePresence(
                employeeId: string,
        ): Promise<EmployeePresence | undefined>;
        upsertEmployeePresence(
                presence: InsertEmployeePresence,
        ): Promise<EmployeePresence>;
        updatePresenceOnClockIn(
                employeeId: string,
                branchId: string,
                eventTime: Date,
                tenantId: string,
        ): Promise<EmployeePresence>;
        updatePresenceOnClockOut(
                employeeId: string,
                eventTime: Date,
                tenantId: string,
        ): Promise<EmployeePresence>;

        // Directory API helpers, each for one park group (S2-17b round 4a).
        getDirectoryEmployee(
                employeeId: string,
                tenantId: string,
        ): Promise<
                | {
                                employee: Employee;
                                branch: Branch | null;
                                department: Department | null;
                                roles: Role[];
                                presence: EmployeePresence | null;
                  }
                | undefined
        >;
        searchDirectoryEmployees(
                query: string,
                limit: number,
                tenantId: string,
        ): Promise<{ employee: Employee; branch: Branch | null }[]>;
        getDirectoryBranchRoster(
                branchId: string,
                status: string | undefined,
                tenantId: string,
        ): Promise<
                {
                        employee: Employee;
                        department: Department | null;
                        roles: Role[];
                        presence: EmployeePresence | null;
                }[]
        >;

        // Reconciliation helpers. `tenantId` limits each to one park group
        // (the platform's job endpoint, S2-17b round 3); unset, every park
        // group, as the app's own timers run them.
        getStuckClockIns(hoursThreshold: number, tenantId?: string): Promise<EmployeePresence[]>;
        closeStalePresenceMarkers(tenantId?: string): Promise<number>;
        syncStuckClockInAlerts(stuck: EmployeePresence[], hours: number, tenantId?: string): Promise<{ created: number; updated: number; resolved: number }>;
        repairPresenceMismatches(tenantId?: string): Promise<{
                mismatches: number;
                repairs: number;
                anomalies: number;
        }>;
        transitionLeavingToLeft(today: Date, tenantId?: string): Promise<number>;
        // SCRUM-794: each named profile's planned Onboard Again employment.
        getPlannedEngagements(employeeIds: string[], executor?: DbExecutor, tenantId?: string): Promise<Map<string, EmployeeEngagement>>;

        // ============================================
        // WEEK-BASED SCHEDULING (Planday-style)
        // ============================================

        // Week plans
        getWeekPlan(
                branchId: string,
                weekStartDate: string, requestedTenantId?: string,
        ): Promise<ScheduleWeekPlanWithDetails | undefined>;
        getWeekPlanById(id: string, requestedTenantId?: string): Promise<ScheduleWeekPlan | undefined>;
        getOrCreateWeekPlan(
                branchId: string,
                weekStartDate: string,
                userId?: string, requestedTenantId?: string,
        ): Promise<ScheduleWeekPlan>;
        deleteWeekPlan(id: string, requestedTenantId?: string): Promise<void>;
        deleteTimeOffByBranchAndDateRange(
                branchId: string,
                startDate: Date,
                endDate: Date,
                type?: string, requestedTenantId?: string,
        ): Promise<EmployeeTimeOff[]>;

        // Shift rows
        getShiftRow(id: string, requestedTenantId?: string): Promise<ScheduleShiftRowWithDetails | undefined>;
        getShiftRowsByDepartment(departmentId: string, requestedTenantId?: string): Promise<ScheduleShiftRow[]>;
        createShiftRow(
                shiftRow: InsertScheduleShiftRow,
                roleIds?: string[], requestedTenantId?: string,
        ): Promise<ScheduleShiftRow>;
        updateShiftRow(
                id: string,
                shiftRow: Partial<InsertScheduleShiftRow>,
                roleIds?: string[], requestedTenantId?: string,
        ): Promise<ScheduleShiftRow>;
        deleteShiftRow(id: string, requestedTenantId?: string): Promise<void>;

        // Shift Groups
        getShiftGroupsByBranch(branchId: string, requestedTenantId?: string): Promise<ShiftGroup[]>;
        getShiftGroup(id: string, requestedTenantId?: string): Promise<ShiftGroup | undefined>;
        createShiftGroup(group: InsertShiftGroup, requestedTenantId?: string): Promise<ShiftGroup>;
        updateShiftGroup(
                id: string,
                updates: Partial<InsertShiftGroup>, requestedTenantId?: string,
        ): Promise<ShiftGroup>;
        deleteShiftGroup(id: string, requestedTenantId?: string): Promise<void>;
        getShiftRowsByGroup(shiftGroupId: string, requestedTenantId?: string): Promise<ScheduleShiftRow[]>;

        // Assignments
        getAssignment(id: string, requestedTenantId?: string): Promise<ScheduleAssignment | undefined>;
        getAssignmentsForDate(
                branchId: string,
                date: string, requestedTenantId?: string,
        ): Promise<ScheduleAssignment[]>;
        createAssignment(
                assignment: InsertScheduleAssignment, requestedTenantId?: string,
        ): Promise<ScheduleAssignment>;
        updateAssignment(
                id: string,
                updates: Partial<InsertScheduleAssignment>, requestedTenantId?: string,
        ): Promise<ScheduleAssignment>;
        deleteAssignment(id: string, requestedTenantId?: string): Promise<void>;
        deleteAssignmentsByShiftRowAndDate(
                shiftRowId: string,
                date: string,
                employeeId?: string, requestedTenantId?: string,
        ): Promise<void>;
        deleteAssignmentsByEmployeeAndDateRange(
                employeeId: string,
                startDate: string,
                endDate: string, executor?: DbExecutor, requestedTenantId?: string,
                options?: { keepSingleShifts?: boolean },
        ): Promise<ScheduleAssignment[]>;

        // Eligibility for week scheduling
        getEligibleEmployeesForShiftRow(
                shiftRowId: string,
                date: string, requestedTenantId?: string,
        ): Promise<Employee[]>;
        getBorrowCandidates(
                shiftRowId: string,
                date: string,
                destinationBranchId: string, requestedTenantId?: string,
        ): Promise<{
                candidates: {
                        employeeId: string;
                        name: string;
                        nickname: string;
                        homeBranchId: string;
                        homeBranchName: string;
                        roles: { id: string; name: string }[];
                        availabilityStatus: "AVAILABLE" | "NOT_AVAILABLE" | "ON_LEAVE";
                        conflictingShiftSummary?: string;
                }[];
                hasSiblingBranches: boolean;
        }>;
        getEmployeeAssignmentsOnDate(
                employeeId: string,
                date: string, requestedTenantId?: string,
        ): Promise<ScheduleAssignment[]>;
        getBorrowedOutAssignments(
                branchId: string,
                startDate: string,
                endDate: string, requestedTenantId?: string,
        ): Promise<
                {
                        id: string;
                        employeeId: string;
                        employeeName: string;
                        shiftDate: string;
                        startTime: string;
                        endTime: string;
                        shiftLabel: string | null;
                        departmentName: string | null;
                        toBranchId: string;
                        toBranchName: string;
                }[]
        >;
        hasEmployeeShiftOnDate(
                employeeId: string,
                date: string,
                excludeAssignmentId?: string, requestedTenantId?: string,
        ): Promise<boolean>;
        hasEmployeeTimeOffOnDate(
                employeeId: string,
                date: string,
                excludeTimeOffId?: string, requestedTenantId?: string,
        ): Promise<boolean>;
        canAssignEmployeeToShift(
                employeeId: string,
                shiftRowId: string,
                date: string,
                options?: { isBorrowed?: boolean }, requestedTenantId?: string,
                executor?: DbExecutor,
        ): Promise<{
                ok: boolean;
                reasonCode?: string;
                message?: string;
                conflictingShift?: {
                        shiftRowId: string;
                        startTime: string;
                        endTime: string;
                };
        }>;
        canAssignCasualWorkerToShift(
                casualWorkerId: string,
                shiftRowId: string,
                date: string, requestedTenantId?: string,
                executor?: DbExecutor,
        ): Promise<{
                ok: boolean;
                reasonCode?: string;
                message?: string;
                conflictingShift?: {
                        shiftRowId: string;
                        startTime: string;
                        endTime: string;
                };
        }>;

        // Duty Types & Duty Blocks
        getDutyTypes(tenantId: string): Promise<DutyType[]>;
        getDutyType(id: string, requestedTenantId?: string): Promise<DutyType | undefined>;
        createDutyType(dutyType: InsertDutyType, requestedTenantId?: string): Promise<DutyType>;
        updateDutyType(
                id: string,
                updates: Partial<InsertDutyType>, requestedTenantId?: string,
        ): Promise<DutyType>;
        deleteDutyType(id: string, requestedTenantId?: string): Promise<void>;
        getDutyBlocks(options: {
                branchId: string;
                date: string;
                employeeId?: string;
        }, requestedTenantId?: string): Promise<DutyBlock[]>;
        getDutyBlocksByDateRange(options: {
                branchId: string;
                startDate: string;
                endDate: string;
        }, requestedTenantId?: string): Promise<DutyBlock[]>;
        getDutyBlock(id: string, requestedTenantId?: string): Promise<DutyBlock | undefined>;
        createDutyBlock(dutyBlock: InsertDutyBlock, requestedTenantId?: string): Promise<DutyBlock>;
        updateDutyBlock(
                id: string,
                updates: Partial<InsertDutyBlock>, requestedTenantId?: string,
        ): Promise<DutyBlock>;
        deleteDutyBlock(id: string, requestedTenantId?: string): Promise<void>;

        // Templates (structural-only: shift rows + requirements + break config)
        getScheduleTemplates(
                branchId: string,
                departmentId?: string,
                shiftGroupId?: string, requestedTenantId?: string,
        ): Promise<any[]>;
        getScheduleTemplate(
                id: string, requestedTenantId?: string,
        ): Promise<ScheduleTemplateWithDetails | undefined>;
        createScheduleTemplate(
                template: InsertScheduleTemplate, requestedTenantId?: string,
        ): Promise<ScheduleTemplate>;
        saveWeekAsTemplate(
                weekPlanId: string,
                name: string,
                userId?: string,
                departmentId?: string,
                shiftGroupId?: string, branchId?: string, weekStartDate?: string, requestedTenantId?: string,
        ): Promise<ScheduleTemplate>;
        applyTemplate(
                templateId: string,
                weekPlanId: string,
                userId?: string, requestedTenantId?: string,
                writes?: ScheduleWriteLog,
        ): Promise<void>;
        deleteScheduleTemplate(id: string, requestedTenantId?: string): Promise<void>;

        // Additive template apply - adds missing shift rows only
        previewTemplateApply(
                templateId: string,
                branchId: string,
                weekStartDate: string, requestedTenantId?: string,
        ): Promise<{
                templateRows: number;
                rowsToAdd: Array<{
                        label: string | null;
                        startTime: string;
                        endTime: string;
                        shiftGroupName?: string;
                        departmentName?: string;
                }>;
                rowsAlreadyExist: Array<{
                        label: string | null;
                        startTime: string;
                        endTime: string;
                        shiftGroupName?: string;
                        departmentName?: string;
                }>;
                assignmentsToApply: number;
                assignmentsIneligible: number;
                timeOffToApply: number;
        }>;
        applyTemplateAdditive(
                templateId: string,
                branchId: string,
                weekStartDate: string,
                userId: string, requestedTenantId?: string,
                writes?: ScheduleWriteLog,
        ): Promise<{
                rowsAdded: number;
                rowsSkipped: number;
                assignmentsApplied: number;
                timeOffApplied: number;
        }>;

        // Scheduling alerts
        getOpenScheduleShiftsSoon(
                branchId: string,
                hoursAhead: number,
        ): Promise<
                {
                        shiftRowId: string;
                        shiftDate: string;
                        startTime: string;
                        endTime: string;
                        departmentName: string | null;
                }[]
        >;

        // Branch events (for scheduling grid)
        getBranchEvents(
                branchId: string,
                startDate: Date,
                endDate: Date,
        ): Promise<BranchEvent[]>;
        getBranchEvent(id: string): Promise<BranchEvent | undefined>;
        createBranchEvent(event: InsertBranchEvent): Promise<BranchEvent>;
        updateBranchEvent(
                id: string,
                event: Partial<InsertBranchEvent>,
        ): Promise<BranchEvent>;
        deleteBranchEvent(id: string): Promise<void>;

        // Studio events (birthday parties, etc.)
        getStudioEvents(options: {
                tenantId: string;
                branchId?: string;
                range?: "upcoming" | "today" | "past" | "all";
                includeArchived?: boolean;
        }): Promise<Event[]>;
        getStudioEvent(id: string): Promise<Event | undefined>;
        createStudioEvent(event: InsertEvent, hosts?: BeoHostPerson[]): Promise<Event>;
        updateStudioEvent(id: string, event: Partial<InsertEvent>, hosts?: BeoHostPerson[]): Promise<Event>;
        deleteStudioEvent(id: string): Promise<void>;

        // Event Tasks (original core tasks)
        getTasksByEventId(eventId: string): Promise<any[]>;
        createEventTask(task: {
                tenantId: string;
                branchId: string;
                eventId: string;
                title: string;
                description?: string | null;
                dueAt: Date;
                departmentId?: string | null;
                requiresPhotoEvidence?: boolean;
                requiresResponses?: boolean;
                createdBy?: string;
        }): Promise<any>;

        // Studio Event Details (for one-off events)
        getStudioEventDetails(
                eventId: string,
        ): Promise<StudioEventDetails | undefined>;
        createStudioEventDetails(
                details: InsertStudioEventDetails,
        ): Promise<StudioEventDetails>;
        updateStudioEventDetails(
                eventId: string,
                details: Partial<InsertStudioEventDetails>,
        ): Promise<StudioEventDetails>;

        // Studio Event Tasks (simple task list for one-off events)
        getStudioEventTasks(
                eventId: string,
        ): Promise<(StudioEventTask & { completedByName?: string | null })[]>;
        getStudioEventTasksForDate(
                date: string,
                branchId?: string,
        ): Promise<StudioEventTaskForToday[]>;
        createStudioEventTask(
                task: InsertStudioEventTask,
        ): Promise<StudioEventTask>;
        updateStudioEventTask(
                id: string,
                task: Partial<InsertStudioEventTask>,
        ): Promise<StudioEventTask>;
        deleteStudioEventTask(id: string): Promise<void>;

        // Studio Event Info Blocks
        getStudioEventInfoBlocks(eventId: string): Promise<StudioEventInfoBlock[]>;
        createStudioEventInfoBlock(
                block: InsertStudioEventInfoBlock,
        ): Promise<StudioEventInfoBlock>;
        updateStudioEventInfoBlock(
                id: string,
                block: Partial<InsertStudioEventInfoBlock>,
        ): Promise<StudioEventInfoBlock>;
        deleteStudioEventInfoBlock(id: string): Promise<void>;

        // Studio Event Bookings
        getStudioEventBookings(eventId: string): Promise<StudioEventBooking[]>;
        getStudioEventBooking(id: string): Promise<StudioEventBooking | undefined>;
        createStudioEventBooking(
                booking: InsertStudioEventBooking,
        ): Promise<StudioEventBooking>;
        updateStudioEventBooking(
                id: string,
                booking: Partial<InsertStudioEventBooking>,
        ): Promise<StudioEventBooking | "payment_method_required" | "not_found">;
        deleteStudioEventBooking(id: string): Promise<void>;

        // Studio Event Form Schema
        getStudioEventFormSchema(
                eventId: string,
        ): Promise<StudioEventFormSchema | undefined>;
        createStudioEventFormSchema(
                schema: InsertStudioEventFormSchema,
        ): Promise<StudioEventFormSchema>;
        updateStudioEventFormSchema(
                eventId: string,
                schema: Partial<InsertStudioEventFormSchema>,
        ): Promise<StudioEventFormSchema>;

        // SOP Articles (franchise-ready scoping)
        getSopArticles(
                tenantId: string,
                activeBranchId?: string | null,
                filters?: { status?: string },
        ): Promise<SopArticle[]>;
        getSopArticle(id: string): Promise<SopArticle | undefined>;
        createSopArticle(article: InsertSopArticle): Promise<SopArticle>;
        updateSopArticle(
                id: string,
                article: Partial<InsertSopArticle>,
        ): Promise<SopArticle>;
        deleteSopArticle(id: string): Promise<void>;

        // Knowledge Base Articles
        getKbArticles(
                tenantId: string,
                filters?: {
                        status?: string;
                        type?: string;
                        branchId?: string;
                        search?: string;
                        allowedBranchIds?: string[];
                },
        ): Promise<KbArticle[]>;
        getKbArticle(id: string): Promise<KbArticle | undefined>;
        createKbArticle(article: InsertKbArticle): Promise<KbArticle>;
        updateKbArticle(
                id: string,
                article: Partial<InsertKbArticle>,
        ): Promise<KbArticle>;
        deleteKbArticle(id: string): Promise<void>;
        publishKbArticle(
                id: string,
                userId: string,
                userName: string,
                changeNotes?: string,
        ): Promise<KbArticle>;
        archiveKbArticle(id: string): Promise<KbArticle>;
        getKbArticleVersions(articleId: string): Promise<KbArticleVersion[]>;

        // Knowledge Files (PDFs, images for RAG)
        getKnowledgeFiles(
                tenantId: string,
                filters?: {
                        branchId?: string;
                        fileType?: string;
                        indexStatus?: string;
                        isActive?: boolean;
                },
        ): Promise<KnowledgeFile[]>;
        getKnowledgeFile(id: string): Promise<KnowledgeFile | undefined>;
        createKnowledgeFile(file: InsertKnowledgeFile): Promise<KnowledgeFile>;
        updateKnowledgeFile(
                id: string,
                file: Partial<InsertKnowledgeFile>,
        ): Promise<KnowledgeFile>;
        deleteKnowledgeFile(id: string): Promise<void>;

        // Knowledge Chunks (text chunks from PDFs for RAG)
        getKnowledgeChunks(fileId: string): Promise<KnowledgeChunk[]>;
        getKnowledgeChunksByTenant(tenantId: string): Promise<KnowledgeChunk[]>;
        createKnowledgeChunk(chunk: InsertKnowledgeChunk): Promise<KnowledgeChunk>;
        deleteKnowledgeChunksForFile(fileId: string): Promise<void>;

        // Ask OTO Threads and Messages
        getAskOtoThreads(userId: string, tenantId: string): Promise<AskOtoThread[]>;
        getAskOtoThread(id: string): Promise<AskOtoThread | undefined>;
        createAskOtoThread(thread: InsertAskOtoThread): Promise<AskOtoThread>;
        updateAskOtoThread(
                id: string,
                thread: Partial<InsertAskOtoThread>,
        ): Promise<AskOtoThread>;
        getAskOtoMessages(threadId: string): Promise<AskOtoMessage[]>;
        createAskOtoMessage(message: InsertAskOtoMessage): Promise<AskOtoMessage>;

        // Dropoff Form Builder
        getDropoffForm(
                tenantId: string,
                branchId?: string,
        ): Promise<DropoffForm | undefined>;
        createDropoffForm(form: InsertDropoffForm): Promise<DropoffForm>;
        updateDropoffForm(
                id: string,
                form: Partial<InsertDropoffForm>,
        ): Promise<DropoffForm>;
        getDropoffFormVersion(id: string): Promise<DropoffFormVersion | undefined>;
        getDropoffFormVersions(formId: string): Promise<DropoffFormVersion[]>;
        createDropoffFormVersion(
                version: InsertDropoffFormVersion,
        ): Promise<DropoffFormVersion>;
        updateDropoffFormVersion(
                id: string,
                version: Partial<InsertDropoffFormVersion>,
        ): Promise<DropoffFormVersion>;
        getLatestDraftVersion(
                formId: string,
        ): Promise<DropoffFormVersion | undefined>;
        getActivePublishedVersion(
                formId: string,
        ): Promise<DropoffFormVersion | undefined>;
        getI18nTranslations(
                versionId: string,
                lang?: string,
        ): Promise<I18nTranslation[]>;
        upsertI18nTranslation(
                translation: InsertI18nTranslation,
        ): Promise<I18nTranslation>;
        bulkUpsertI18nTranslations(
                translations: InsertI18nTranslation[],
        ): Promise<void>;
        createTranslationJob(job: InsertTranslationJob): Promise<TranslationJob>;
        updateTranslationJob(
                id: string,
                job: Partial<InsertTranslationJob>,
        ): Promise<TranslationJob>;

        // Fix Reports (camera-first quick reporting)
        getFixReports(
                tenantId: string,
                filters?: {
                        branchId?: string;
                        /** SCRUM-657: only these branches (none = no rows). */
                        branchIds?: string[];
                        status?: string;
                        reportedBy?: string;
                        priority?: string;
                        locationId?: string;
                        fromDate?: Date;
                        toDate?: Date;
                        completedFrom?: Date;
                        completedTo?: Date;
                },
        ): Promise<FixReport[]>;
        getFixReport(id: string): Promise<FixReport | undefined>;
        archiveFixReport(id: string, deletedBy: { id: string; name: string }): Promise<FixReport | undefined>;
        getFixReportWithDetails(
                id: string,
        ): Promise<
                | {
                                report: FixReport;
                                comments: FixComment[];
                                location?: { id: string; name: string };
                  }
                | undefined
        >;
        createFixReport(report: InsertFixReport): Promise<FixReport>;
        updateFixReport(
                id: string,
                report: Partial<InsertFixReport>,
        ): Promise<FixReport>;
        closeFixReport(
                id: string,
                closedByUserId: string | null,
                closedBySupplierTokenId: string | null,
                doneNote?: string,
        ): Promise<FixReport>;

        // Fix Comments
        getFixComments(fixId: string): Promise<FixComment[]>;
        createFixComment(comment: InsertFixComment): Promise<FixComment>;

        // Fix Supplier Tokens (Magic Link)
        getFixSupplierTokens(tenantId: string): Promise<FixSupplierToken[]>;
        getFixSupplierToken(id: string): Promise<FixSupplierToken | undefined>;
        getFixSupplierTokenByHash(
                tokenHash: string,
        ): Promise<FixSupplierToken | undefined>;
        createFixSupplierToken(
                token: InsertFixSupplierToken,
        ): Promise<FixSupplierToken>;
        updateFixSupplierToken(
                id: string,
                updates: Partial<InsertFixSupplierToken>,
        ): Promise<FixSupplierToken>;
        updateFixSupplierTokenLastUsed(id: string): Promise<void>;
        deleteFixSupplierToken(id: string): Promise<void>;

        // Training Modules (franchise-ready scoping)
        getTrainingModules(
                tenantId: string,
                activeBranchId?: string | null,
        ): Promise<TrainingModule[]>;
        getTrainingModule(id: string): Promise<TrainingModule | undefined>;
        createTrainingModule(module: InsertTrainingModule): Promise<TrainingModule>;
        updateTrainingModule(
                id: string,
                module: Partial<InsertTrainingModule>,
        ): Promise<TrainingModule>;
        deleteTrainingModule(id: string): Promise<void>;

        // Checklist Templates
        getChecklistTemplates(
                tenantId: string,
                branchId: string | null,
        ): Promise<any[]>;
        getChecklistTemplateWithItems(
                id: string,
                tenantId?: string,
        ): Promise<any | undefined>;
        createChecklistTemplate(
                template: {
                        tenantId: string;
                        name: string;
                        description?: string | null;
                        branchId?: string | null;
                        departmentId?: string | null;
                        checklistType?: string;
                        recurrence?: string;
                        scheduledTime?: string | null;
                        checkerRounds?: number | null;
                        scheduleTime1?: string | null;
                        scheduleTime2?: string | null;
                        scheduleTime3?: string | null;
                        scheduleTime4?: string | null;
                        scheduleTime5?: string | null;
                        assignedEmployeeId?: string | null;
                        /** Every employee the template names (SCRUM-658); the column above is set to the first. */
                        assignedEmployeeIds?: string[];
                        assignedRoleId?: string | null;
                        assignedDepartmentId?: string | null;
                        allowedCheckerRoles?: string[];
                        locationId?: string | null;
                        requiresPhotoEvidence?: boolean;
                        referenceMediaUrls?: string[];
                        weeklyDays?: string[];
                        monthlyDay?: number | null;
                        createdBy?: string;
                },
                items: {
                        title: string;
                        description?: string;
                        requiresNote?: boolean;
                        requiresPhoto?: boolean;
                         cameraEnabled?: boolean;
                         galleryEnabled?: boolean;
                        isCritical?: boolean;
                        linkedToFix?: boolean;
                        referenceMediaUrls?: string[];
                        departmentId?: string;
                        zoneLabel?: string;
                }[],
        ): Promise<any>;

        // ============================================
        // PAYROLL MODULE
        // ============================================

        // Payroll Periods
        getPayrollPeriods(operatorId: string): Promise<PayrollPeriod[]>;
        getPayrollPeriod(id: string): Promise<PayrollPeriod | undefined>;
        getPayrollPeriodWithRuns(
                id: string,
        ): Promise<PayrollPeriodWithRuns | undefined>;
        createPayrollPeriod(period: InsertPayrollPeriod): Promise<PayrollPeriod>;
        updatePayrollPeriod(
                id: string,
                period: Partial<InsertPayrollPeriod>,
        ): Promise<PayrollPeriod>;

        // Payroll Runs
        getPayrollRuns(periodId: string): Promise<PayrollRun[]>;
        getPayrollRun(id: string): Promise<PayrollRun | undefined>;
        getPayrollRunWithDetails(
                id: string,
        ): Promise<PayrollRunWithDetails | undefined>;
        createPayrollRun(run: InsertPayrollRun): Promise<PayrollRun>;
        updatePayrollRun(
                id: string,
                run: Partial<InsertPayrollRun>,
        ): Promise<PayrollRun>;

        // Employee Payroll Profiles
        getEmployeePayrollProfile(
                employeeId: string,
        ): Promise<EmployeePayrollProfile | undefined>;
        getEmployeePayrollProfiles(
                operatorId: string,
        ): Promise<EmployeePayrollProfile[]>;
        createEmployeePayrollProfile(
                profile: InsertEmployeePayrollProfile,
        ): Promise<EmployeePayrollProfile>;
        updateEmployeePayrollProfile(
                id: string,
                profile: Partial<InsertEmployeePayrollProfile>,
        ): Promise<EmployeePayrollProfile>;

        // Time Adjustments
        getTimeAdjustments(
                employeeId: string,
                startDate?: string,
                endDate?: string,
        ): Promise<TimeAdjustment[]>;
        createTimeAdjustment(
                adjustment: InsertTimeAdjustment,
        ): Promise<TimeAdjustment>;
        updateTimeAdjustment(
                id: string,
                adjustment: Partial<InsertTimeAdjustment>,
        ): Promise<TimeAdjustment>;

        // Payroll Day Reconciliations
        getPayrollDayReconciliations(
                runId: string,
        ): Promise<PayrollDayReconciliation[]>;
        createPayrollDayReconciliation(
                reconciliation: InsertPayrollDayReconciliation,
        ): Promise<PayrollDayReconciliation>;
        deletePayrollDayReconciliationsByRun(runId: string): Promise<void>;

        // Payroll Exceptions
        getPayrollExceptions(runId: string): Promise<PayrollException[]>;
        getPayrollException(
                id: string,
        ): Promise<PayrollExceptionWithDetails | undefined>;
        createPayrollException(
                exception: InsertPayrollException,
        ): Promise<PayrollException>;
        updatePayrollException(
                id: string,
                exception: Partial<InsertPayrollException>,
        ): Promise<PayrollException>;
        deletePayrollExceptionsByRun(runId: string): Promise<void>;

        // Payroll Exception Approvals
        createPayrollExceptionApproval(
                approval: InsertPayrollExceptionApproval,
        ): Promise<PayrollExceptionApproval>;

        // Payroll Line Items
        getPayrollLineItems(
                runId: string,
                employeeId?: string,
        ): Promise<PayrollLineItem[]>;
        createPayrollLineItem(
                item: InsertPayrollLineItem,
        ): Promise<PayrollLineItem>;
        deletePayrollLineItemsByRun(runId: string): Promise<void>;

        // Payroll Employee Summaries
        getPayrollEmployeeSummaries(
                runId: string,
        ): Promise<PayrollEmployeeSummary[]>;
        getPayrollEmployeeSummary(
                runId: string,
                employeeId: string,
        ): Promise<PayrollEmployeeSummary | undefined>;
        getPayrollSummariesByEmployee(
                employeeId: string,
        ): Promise<PayrollEmployeeSummary[]>;
        createPayrollEmployeeSummary(
                summary: InsertPayrollEmployeeSummary,
        ): Promise<PayrollEmployeeSummary>;
        updatePayrollEmployeeSummary(
                id: string,
                summary: Partial<InsertPayrollEmployeeSummary>,
        ): Promise<PayrollEmployeeSummary>;
        deletePayrollEmployeeSummariesByRun(runId: string): Promise<void>;

        // Payslips
        getPayslips(employeeId: string): Promise<Payslip[]>;
        getPayslip(id: string): Promise<Payslip | undefined>;
        getPayslipsByRun(runId: string): Promise<Payslip[]>;
        createPayslip(payslip: InsertPayslip): Promise<Payslip>;

        // Salary Advances
        getSalaryAdvances(employeeId: string): Promise<SalaryAdvance[]>;
        getActiveSalaryAdvances(employeeId: string): Promise<SalaryAdvance[]>;
        getSalaryAdvance(id: string): Promise<SalaryAdvance | undefined>;
        createSalaryAdvance(advance: InsertSalaryAdvance): Promise<SalaryAdvance>;
        updateSalaryAdvance(
                id: string,
                advance: Partial<InsertSalaryAdvance>,
        ): Promise<SalaryAdvance>;

        // Salary Advance Repayments
        getSalaryAdvanceRepayments(
                advanceId: string,
        ): Promise<SalaryAdvanceRepayment[]>;
        createSalaryAdvanceRepayment(
                repayment: InsertSalaryAdvanceRepayment,
        ): Promise<SalaryAdvanceRepayment>;

        // Statutory Rule Sets
        getStatutoryRuleSets(countryCode: string): Promise<StatutoryRuleSet[]>;
        getActiveStatutoryRuleSet(
                countryCode: string,
                asOfDate: string,
        ): Promise<StatutoryRuleSet | undefined>;
        createStatutoryRuleSet(
                ruleSet: InsertStatutoryRuleSet,
        ): Promise<StatutoryRuleSet>;

        // Statutory Calculation Results
        getStatutoryCalculationResults(
                runId: string,
                employeeId: string,
        ): Promise<StatutoryCalculationResult | undefined>;
        createStatutoryCalculationResult(
                result: InsertStatutoryCalculationResult,
        ): Promise<StatutoryCalculationResult>;
        deleteStatutoryCalculationResultsByRun(runId: string): Promise<void>;

        // Payroll Policy Settings
        getPayrollPolicySettings(
                operatorId: string,
        ): Promise<PayrollPolicySettings | undefined>;
        createPayrollPolicySettings(
                settings: InsertPayrollPolicySettings,
        ): Promise<PayrollPolicySettings>;
        updatePayrollPolicySettings(
                id: string,
                settings: Partial<InsertPayrollPolicySettings>,
        ): Promise<PayrollPolicySettings>;
}

// The Fix Board UI exposes a simplified status filter (pending / acknowledged /
// completed) that doesn't map 1:1 onto the underlying `fix_report_status` enum
// (new, in_progress, fixed, closed, pending, done). Passing an unmapped UI value
// straight into a Postgres enum comparison throws "invalid input value for enum"
// (e.g. status=acknowledged or status=completed). Always resolve through this
// helper before filtering fix report rows by status.
const FIX_REPORT_STATUS_FILTER_MAP: Record<string, string[]> = {
        pending: ["new", "pending"],
        acknowledged: ["in_progress"],
        completed: ["done"],
};
export function resolveFixReportStatusFilter(status: string): string[] {
        return FIX_REPORT_STATUS_FILTER_MAP[status] || [status];
}

/**
 * Whose Activity Logbook rows a read returns (S2-17b round 4a): the park
 * group's own rows — every row carries one from migration 0006 — and, of
 * those, the ones the reader may see by branch.
 *
 * The branch rule is the app's own (its `/api/activity-logs` before the lift):
 * a reader with every branch sees every row, the rows about no branch
 * included; any other reader sees only the rows of their branches. A row the
 * previous release wrote without a park group during the hand-over is shown
 * by its branch, as it was before 0006.
 */
export interface ActivityParkGroup {
        tenantId: string;
        /** Every branch of the park group, for the hand-over's rows with no park group. */
        parkGroupBranchIds: string[];
        /** The branches the reader may see; null for a reader with every branch. */
        readerBranchIds: string[] | null;
}

function activityParkGroupScope(scope: ActivityParkGroup) {
        const ofParkGroup = or(
                eq(activityLog.tenantId, scope.tenantId),
                scope.parkGroupBranchIds.length > 0
                        ? and(isNull(activityLog.tenantId), inArray(activityLog.branchId, scope.parkGroupBranchIds))
                        : undefined,
        )!;
        if (scope.readerBranchIds === null) return ofParkGroup;
        return and(
                ofParkGroup,
                scope.readerBranchIds.length > 0 ? inArray(activityLog.branchId, scope.readerBranchIds) : sql`false`,
        )!;
}

/**
 * An Activity row as a caller writes it (round 4b): `tenant_id` is NOT NULL
 * now, and `createActivityLog` works the park group out, so a caller may name
 * it or leave it to the row's own links.
 */
export type ActivityLogInput = Omit<InsertActivityLog, "tenantId"> & { tenantId?: string | null };

/**
 * Attention items are written under a transaction-level advisory lock on
 * their park group, rule and entity (S2-17b round 4b, H20), so two writers of
 * the same item — the engine's run and a route's trigger at once — make one
 * row, never two. Ours, beside the night batches' 0x0712.
 */
export const ATTENTION_ITEM_LOCK_NAMESPACE = 0x0713;

/**
 * Whose Attention items a reader sees (S2-17b round 4b).
 *
 * Every item carries its park group (`tenant_id`, NOT NULL from 0007): the
 * park group whose data raised it. So a reader sees their own park group's
 * items and never another's. Of those, the branch rule the Activity Logbook
 * already follows (round 4a, the app's own logbook rule): a reader with every
 * branch sees every item, the ones about no branch included (a checklist
 * finding with no branch, a login not set up for someone not yet seated); any
 * other reader sees the items of their branches only.
 *
 * Until 4b the items had no park group, so only a branch-owned item whose
 * employee and contract agreed with its branch could be shown, and the
 * branchless ones were withheld from everybody.
 */
export interface AttentionReadScope {
        tenantId: string;
        /** The branches the reader may see; null for a reader with every branch. */
        branchIds: string[] | null;
}

function attentionReadScope(scope: AttentionReadScope) {
        const ofParkGroup = eq(attentionItems.tenantId, scope.tenantId);
        if (scope.branchIds === null) return ofParkGroup;
        return and(
                ofParkGroup,
                scope.branchIds.length > 0 ? inArray(attentionItems.branchId, scope.branchIds) : sql`false`,
        )!;
}

/** The old payroll engine's rule rows only (SCRUM-567, migration 0021's rule_format). */
const LEGACY_RULE_FORMAT = eq(statutoryRuleSets.ruleFormat, "legacy-v1");

/** The default park group in SQL: slug `default`, else the only park group (0006's rule). */
const DEFAULT_PARK_GROUP_SQL = sql`coalesce(
        (select dpg.id from tenants dpg where dpg.slug = ${DEFAULT_TENANT_SLUG}),
        (select min(opg.id::text)::uuid from tenants opg having count(*) = 1))`;

/**
 * Is a row of round 6's document tables (`templates`, `policy_documents`,
 * `asset_catalog`, `leave_policies`) the park group's? Its own `tenant_id`
 * says (migration 0008). A row with none is one the release before wrote
 * during the hand-over: until round 7's backfill places it, it reads as its
 * branch's park group's where it has a branch, else the default park group's
 * — where it was read before (server/lib/documentParkGroups.ts).
 */
function documentOwnedBy(tenantColumn: AnyPgColumn, tenantId: string, branchColumn?: AnyPgColumn) {
        const handOver = branchColumn
                ? sql`coalesce((select hob.tenant_id from branches hob where hob.id = ${branchColumn}), ${DEFAULT_PARK_GROUP_SQL})`
                : DEFAULT_PARK_GROUP_SQL;
        return sql`(${tenantColumn} = ${tenantId}::uuid or (${tenantColumn} is null and ${handOver} = ${tenantId}::uuid))`;
}

// Parent removal must not cascade into a historical child outside the caller's park.
const scheduleDeleteChildren: Record<string, Array<[string, string]>> = {
        schedule_week_plans: [["schedule_shift_rows", "week_plan_id"], ["schedule_assignments", "week_plan_id"], ["schedule_templates", "source_week_plan_id"]],
        schedule_shift_rows: [["schedule_shift_row_roles", "shift_row_id"], ["schedule_assignments", "shift_row_id"], ["schedule_shift_breaks", "shift_row_id"]],
        schedule_assignments: [["schedule_shift_breaks", "assignment_id"], ["duty_blocks", "assignment_id"]],
        schedule_templates: [["schedule_template_rows", "template_id"], ["schedule_template_time_off", "template_id"]],
        schedule_template_rows: [["schedule_template_row_roles", "template_row_id"], ["schedule_template_assignments", "template_row_id"]],
        schedule_template_assignments: [["schedule_template_duty_blocks", "template_assignment_id"]],
};

export async function assertScheduleDeleteScope(
        tableName: string, ids: readonly string[], tenantId?: string, executor: DbExecutor = db,
): Promise<void> {
        if (tenantId === undefined || ids.length === 0) return;
        if (!tenantId) throw new ScheduleScopeError();
        for (const [child, foreignKey] of scheduleDeleteChildren[tableName] || []) {
                const table = sql.raw('"otoapp"."' + child + '"');
                const column = sql.raw('"' + child + '"."' + foreignKey + '"');
                const values = sql.join(ids.map((id) => sql`${id}`), sql`, `);
                const scope = scheduleParkPredicate(child, tenantId);
                const invalid = await executor.execute(sql`SELECT 1 FROM ${table}
                        WHERE ${column} IN (${values}) AND (${scope}) IS NOT TRUE LIMIT 1`);
                if (invalid.rows.length) throw new ScheduleScopeError();
                if (scheduleDeleteChildren[child]) {
                        const children = await executor.execute(sql`SELECT id FROM ${table} WHERE ${column} IN (${values})`);
                        await assertScheduleDeleteScope(child, children.rows.map((row) => String(row.id)), tenantId, executor);
                }
        }
}

function scheduleOwnedValues<T>(value: T, tenantId?: string): T {
        if (tenantId === undefined) return value;
        if (Array.isArray(value)) return value.map((row) => ({ ...row, tenantId })) as T;
        return { ...value, tenantId };
}

export class DatabaseStorage implements IStorage {
        sessionStore: session.Store;

        constructor() {
                this.sessionStore = new PostgresSessionStore({
                        pool,
                        createTableIfMissing: true,
                });
        }

        async getUser(id: string): Promise<User | undefined> {
                const [user] = await db.select().from(users).where(eq(users.id, id));
                return user || undefined;
        }

        async getUserByEmail(email: string): Promise<User | undefined> {
                const [user] = await db
                        .select()
                        .from(users)
                        .where(sql`lower(${users.email}) = lower(${email})`);
                return user || undefined;
        }

        async getUserByPhoneE164(phoneE164: string): Promise<User | undefined> {
                const [user] = await db
                        .select()
                        .from(users)
                        .where(eq(users.phoneE164, phoneE164));
                return user || undefined;
        }

        async getUserByPlatformUserId(
                platformUserId: string,
        ): Promise<User | undefined> {
                const [user] = await db
                        .select()
                        .from(users)
                        .where(eq(users.platformUserId, platformUserId));
                return user || undefined;
        }

        async createUser(insertUser: InsertUser, tenantId?: string): Promise<User> {
                const [user] = await db.insert(users).values(insertUser).returning();

                if (user.fullName) {
                        try {
                                // A name alone is never enough to link across tenants.
                                let linkTenantId = tenantId;
                                if (!linkTenantId) {
                                        const knownTenants = await db.select({ id: tenants.id }).from(tenants).limit(2);
                                        if (knownTenants.length === 1) linkTenantId = knownTenants[0].id;
                                }
                                if (!linkTenantId) return user;
                                const [matchingEmployee] = await db
                                        .select({ id: employees.id })
                                        .from(employees)
                                        .where(
                                                and(
                                                        eq(employees.tenantId, linkTenantId),
                                                        sql`LOWER(TRIM(${employees.fullName})) = LOWER(TRIM(${user.fullName}))`,
                                                        sql`LOWER(TRIM(${employees.email})) = LOWER(TRIM(${user.email}))`,
                                                        isNull(employees.userId),
                                                ),
                                        )
                                        .limit(1);

                                if (matchingEmployee) {
                                        await db
                                                .update(employees)
                                                .set({ userId: user.id })
                                                .where(eq(employees.id, matchingEmployee.id));
                                        console.log(
                                                `[User] Auto-linked user "${user.fullName}" to employee ${matchingEmployee.id}`,
                                        );
                                }
                        } catch (err) {
                                console.error(
                                        `[User] Failed to auto-link employee for "${user.fullName}":`,
                                        err,
                                );
                        }
                }

                return user;
        }

        async updateUser(id: string, userData: Partial<InsertUser>, executor: DbExecutor = db): Promise<User> {
                const [user] = await executor
                        .update(users)
                        .set({ ...userData, updatedAt: new Date() })
                        .where(eq(users.id, id))
                        .returning();
                return user;
        }

        async getUsers(): Promise<User[]> {
                return db.select().from(users).orderBy(desc(users.createdAt));
        }

        async getUserWithBranchAccess(
                id: string,
                trustedTenant?: { tenantId: string },
        ): Promise<UserWithBranchAccess | undefined> {
                const user = await this.getUser(id);
                if (!user) return undefined;

                // Track advisor access policy fields for effective-role and branch-scope mapping.
                // These are only used when user.role === "advisor".
                let advisorAccessLevel: string | undefined;
                let advisorBranchScope: string | undefined;   // "ALL" | "SELECTED"
                let advisorBranchIds: string[] | undefined;   // populated when scope is "SELECTED"

                // Helper: capture advisor policy fields from any resolved access policy record
                const captureAdvisorPolicy = (policy: { accessLevel?: string | null; branchScope?: string | null; branchIds?: string[] | null } | null | undefined) => {
                        if (!policy) return;
                        if (policy.accessLevel && !advisorAccessLevel) advisorAccessLevel = policy.accessLevel;
                        if (policy.branchScope && !advisorBranchScope)  advisorBranchScope = policy.branchScope;
                        if (policy.branchIds   && !advisorBranchIds)    advisorBranchIds   = policy.branchIds as string[];
                };

                const branchAccess = await this.getUserBranchAccess(id);
                // Global admins and legacy admins have all branches access
                // Operator admins get their branches populated via operatorId
                const hasAllBranchesAccess =
                        user.role === "admin" ||
                        user.role === "global_admin" ||
                        branchAccess.some((ba) => ba.accessScope === "all_branches");

                let allowedBranchIds: string[] = [];
                if (hasAllBranchesAccess) {
                        allowedBranchIds = []; // Empty array means all branches allowed
                } else if (user.role === "operator_admin" && user.operatorId) {
                        // Operator admins get branches from their operator
                        const operatorBranches = await db
                                .select()
                                .from(branches)
                                .where(eq(branches.operatorId, user.operatorId));
                        allowedBranchIds = operatorBranches.map((b) => b.id);
                } else {
                        allowedBranchIds = branchAccess
                                .filter((ba) => ba.branchId)
                                .map((ba) => ba.branchId!);
                }

                // A mapped caller supplies this only after verifying its linked
                // user/legal-entity/tenant binding. Resolve policies in that tenant
                // before the legacy fallback can choose another park group.
                // Extract tenantId from first branch access record (all records for a user should have same tenantId)
                // If no branch access records, fall back to getting tenantId from existing branches
                let tenantId =
                        trustedTenant?.tenantId ?? (branchAccess.length > 0 ? branchAccess[0].tenantId : undefined);
                if (!tenantId) {
                        // Fallback: get from existing branches
                        const existingBranches = await db
                                .select({ tenantId: branches.tenantId })
                                .from(branches)
                                .limit(1);
                        if (existingBranches.length > 0 && existingBranches[0].tenantId) {
                                tenantId = existingBranches[0].tenantId;
                        }
                }
                if (!tenantId) {
                        /**
                         * Last fallback: the default tenant, which is where
                         * `resolveTenantId` in routes.ts and the six
                         * `getDefaultTenantId` helpers under server/core all
                         * end up. Without this step the chain above stops one
                         * short of theirs, and a user with no branch access in
                         * a deployment whose `branches` table is still empty
                         * gets `undefined` — which is what a launcher-
                         * provisioned user is, because provisioning writes
                         * `users` and nothing else in this schema. That value
                         * then reaches handlers as a session field they treat
                         * as present: `/api/employees/bulk-update` answers
                         * "Tenant ID not found", `/api/org-chart/nodes`
                         * answers 401, `POST /api/duty-types` hits a NOT NULL
                         * on `tenant_id`, and the BEO reads quietly return
                         * nothing.
                         *
                         * This picks a tenant; it does not prove it is the
                         * right one. In a deployment with more than one tenant
                         * and a user with no branch access there is no correct
                         * answer available here, and this returns the default
                         * rather than none. It also does not create the tenant
                         * — a read path must not write — so a database with no
                         * tenant row at all still resolves to undefined, and
                         * the seed is what fills that in.
                         */
                        const [defaultTenant] = await db
                                .select({ id: tenants.id })
                                .from(tenants)
                                .where(eq(tenants.slug, DEFAULT_TENANT_SLUG))
                                .limit(1);
                        tenantId = defaultTenant?.id ?? undefined;
                }

                // Get module access from access_policies
                // First try to find via employee->person chain (proper way for employee-linked users)
                // Then fall back to coreUserId lookup (legacy/direct lookup)
                let modules:
                        | {
                                        core: boolean;
                                        hr: boolean;
                                        studio: boolean;
                                        events?: boolean;
                                        ops?: boolean;
                                        setup?: boolean;
                          }
                        | undefined;

                // Look up through employee->person->access_policy chain
                // Primary: match by employees.user_id
                // Fallback: match by email (handles cases where user_id link was never set)
                let [employeeRecord] = await db
                        .select({
                                id: employees.id,
                                personId: employees.personId,
                                profilePhotoPath: employees.profilePhotoPath,
                        })
                        .from(employees)
                        .where(trustedTenant
                                ? and(eq(employees.userId, id), eq(employees.tenantId, trustedTenant.tenantId))
                                : eq(employees.userId, id));

                if (!employeeRecord && user.email) {
                        const emailLower = user.email.toLowerCase();
                        const empsByEmail = await db
                                .select({
                                        id: employees.id,
                                        personId: employees.personId,
                                        profilePhotoPath: employees.profilePhotoPath,
                                        phoneE164: employees.phoneE164,
                                        fullName: employees.fullName,
                                })
                                .from(employees)
                                .where(trustedTenant
                                        ? and(sql`lower(${employees.email}) = ${emailLower}`, eq(employees.tenantId, trustedTenant.tenantId))
                                        : sql`lower(${employees.email}) = ${emailLower}`);
                        if (empsByEmail.length === 1) {
                                employeeRecord = empsByEmail[0];
                        } else if (empsByEmail.length > 1) {
                                const match = user.phoneE164
                                        ? empsByEmail.find((e) => e.phoneE164 === user.phoneE164)
                                        : empsByEmail.find((e) => e.fullName === user.fullName);
                                if (match) {
                                        employeeRecord = match;
                                }
                        }
                }

                if (employeeRecord?.personId) {
                        const [accessPolicyByPerson] = await db
                                .select()
                                .from(accessPolicies)
                                .where(and(eq(accessPolicies.personId, employeeRecord.personId), eq(accessPolicies.tenantId, tenantId!)));
                        if (accessPolicyByPerson?.modules) {
                                modules = accessPolicyByPerson.modules as {
                                        core: boolean;
                                        hr: boolean;
                                        studio: boolean;
                                        events?: boolean;
                                        ops?: boolean;
                                        setup?: boolean;
                                };
                        }
                        captureAdvisorPolicy(accessPolicyByPerson);
                }

                // Fall back to direct coreUserId lookup if no modules found via employee chain
                if (!modules) {
                        const [accessPolicy] = await db
                                .select()
                                .from(accessPolicies)
                                .where(and(eq(accessPolicies.coreUserId, id), eq(accessPolicies.tenantId, tenantId!)));
                        if (accessPolicy?.modules) {
                                modules = accessPolicy.modules as {
                                        core: boolean;
                                        hr: boolean;
                                        studio: boolean;
                                        events?: boolean;
                                        ops?: boolean;
                                        setup?: boolean;
                                };
                        }
                        captureAdvisorPolicy(accessPolicy);
                }

                // Fall back to person email lookup (for advisors who have no employee record)
                if (!modules && user.email) {
                        const [personByEmail] = await db
                                .select({ id: people.id })
                                .from(people)
                                .where(eq(people.email, user.email));
                        if (personByEmail) {
                                const [accessPolicyByPerson] = await db
                                        .select()
                                        .from(accessPolicies)
                                        .where(and(eq(accessPolicies.personId, personByEmail.id), eq(accessPolicies.tenantId, tenantId!)));
                                if (accessPolicyByPerson?.modules) {
                                        modules = accessPolicyByPerson.modules as {
                                                core: boolean;
                                                hr: boolean;
                                                studio: boolean;
                                                events?: boolean;
                                                ops?: boolean;
                                                setup?: boolean;
                                        };
                                }
                                captureAdvisorPolicy(accessPolicyByPerson);
                        }
                }

                // ── Advisor effective-role + branch-scope resolution ──────────────────────
                // users.role stays "advisor" in the DB for identity/org-chart purposes; only
                // the in-memory session object carries the resolved effective role so all
                // downstream middleware (requireRole, requireModule, permission endpoints) and
                // the frontend mode-switcher work correctly without a branch/contract/schedule
                // requirement.

                const advisorGrant = user.role === "advisor" && user.isActive && user.accessMode === "full" && tenantId
                        && branchAccess.some(row => row.accessScope === "all_branches")
                        && branchAccess.every(row => row.tenantId === tenantId)
                        ? await db.select({ userId: advisorAccountantGrants.userId }).from(advisorAccountantGrants)
                                .where(and(eq(advisorAccountantGrants.userId, id), eq(advisorAccountantGrants.tenantId, tenantId))).limit(1)
                        : [];

                let effectiveRole: User["role"] = user.role === "accountant" ? "manager" : user.role;
                let effectiveHasAllBranchesAccess = hasAllBranchesAccess;
                let effectiveAllowedBranchIds = allowedBranchIds;

                if (user.role === 'advisor') {
                        // 1. Map accessLevel → effective RBAC role
                        switch ((advisorAccessLevel ?? '').toUpperCase()) {
                                case 'ADMIN':    effectiveRole = 'admin';   break;
                                case 'MANAGER':  effectiveRole = 'manager'; break;
                                case 'STAFF':
                                default:         effectiveRole = 'staff';   break;
                        }

                        // 2. Determine branch access from access policy branchScope.
                        //    - ADMIN and MANAGER advisors get all-branches access by default (same as
                        //      regular admin/manager whose getRoleDefaultBranchScope returns "ALL").
                        //    - STAFF advisors use the access policy's branchScope:
                        //        "ALL"      → all branches (no physical assignment needed)
                        //        "SELECTED" → only the explicitly listed branch IDs
                        //        (absent)   → fall back to whatever userBranchAccess records say
                        if (effectiveRole === 'admin' || effectiveRole === 'manager') {
                                effectiveHasAllBranchesAccess = true;
                                effectiveAllowedBranchIds = [];
                        } else {
                                // STAFF advisor: honour access policy branchScope if present
                                const policyScope = (advisorBranchScope ?? '').toUpperCase();
                                if (policyScope === 'ALL') {
                                        effectiveHasAllBranchesAccess = true;
                                        effectiveAllowedBranchIds = [];
                                } else if (policyScope === 'SELECTED' && advisorBranchIds && advisorBranchIds.length > 0) {
                                        effectiveHasAllBranchesAccess = false;
                                        effectiveAllowedBranchIds = advisorBranchIds;
                                }
                                // else: fall through to whatever userBranchAccess records provided
                        }
                }

                return {
                        ...user,
                        role: effectiveRole,
                        ...((advisorGrant.length > 0 || user.role === "accountant") && user.isActive && tenantId &&
                            branchAccess.every(row => row.tenantId === tenantId)
                            ? { accountantAccount: true as const } : {}),
                        ...(user.role === "advisor" ? { advisorAccount: true as const } : {}),
                        branchAccess,
                        hasAllBranchesAccess: effectiveHasAllBranchesAccess,
                        allowedBranchIds: effectiveHasAllBranchesAccess ? [] : effectiveAllowedBranchIds,
                        tenantId,
                        modules,
                        linkedEmployeeId: employeeRecord?.id,
                        linkedEmployeeProfilePhoto:
                                employeeRecord?.profilePhotoPath ||
                                user.profilePhotoPath ||
                                null,
                };
        }

        async getUsersWithBranchAccess(): Promise<UserWithBranchAccess[]> {
                const allUsers = await this.getUsers();
                const result: UserWithBranchAccess[] = [];

                for (const user of allUsers) {
                        const branchAccess = await this.getUserBranchAccess(user.id);
                        const hasAllBranchesAccess =
                                user.role === "admin" ||
                                user.role === "global_admin" ||
                                branchAccess.some((ba) => ba.accessScope === "all_branches");

                        let allowedBranchIds: string[] = [];
                        if (hasAllBranchesAccess) {
                                allowedBranchIds = [];
                        } else if (user.role === "operator_admin" && user.operatorId) {
                                const operatorBranches = await db
                                        .select()
                                        .from(branches)
                                        .where(eq(branches.operatorId, user.operatorId));
                                allowedBranchIds = operatorBranches.map((b) => b.id);
                        } else {
                                allowedBranchIds = branchAccess
                                        .filter((ba) => ba.branchId)
                                        .map((ba) => ba.branchId!);
                        }

                        result.push({
                                ...user,
                                branchAccess,
                                hasAllBranchesAccess,
                                allowedBranchIds,
                        });
                }

                return result;
        }

        async getUserBranchAccess(userId: string, executor: DbExecutor = db): Promise<UserBranchAccess[]> {
                return executor
                        .select()
                        .from(userBranchAccess)
                        .where(eq(userBranchAccess.userId, userId));
        }

        async setUserBranchAccess(
                userId: string,
                accessScope: "all_branches" | "selected_branches",
                branchIds?: string[],
                tenantId?: string,
                executor: DbExecutor = db,
        ): Promise<void> {
                // Preserve a user's explicit tenant before considering new branch assignments.
                let resolvedTenantId = tenantId;
                const existingAccess = await this.getUserBranchAccess(userId, executor);
                if (!resolvedTenantId && existingAccess.length > 0) {
                        const tenantIds = new Set(existingAccess.map(row => row.tenantId));
                        if (tenantIds.size !== 1) throw new Error("User tenant access is ambiguous");
                        resolvedTenantId = existingAccess[0].tenantId;
                }
                if (!resolvedTenantId && branchIds && branchIds.length > 0) {
                        const selected = await executor
                                .select({ id: branches.id, tenantId: branches.tenantId })
                                .from(branches)
                                .where(inArray(branches.id, [...new Set(branchIds)]));
                        const tenantIds = new Set(selected.map(branch => branch.tenantId));
                        if (selected.length !== new Set(branchIds).size || tenantIds.size !== 1) {
                                throw new Error("Branch access crosses tenant boundaries");
                        }
                        resolvedTenantId = selected[0].tenantId;
                }

                if (!resolvedTenantId) {
                        const knownTenants = await executor.select({ id: tenants.id }).from(tenants).limit(2);
                        if (knownTenants.length === 1) resolvedTenantId = knownTenants[0].id;
                }

                if (!resolvedTenantId) throw new Error("User tenant access cannot be established");
                if (existingAccess.some(row => row.tenantId !== resolvedTenantId)) {
                        throw new Error("User tenant access cannot be moved");
                }
                const selectedIds = [...new Set(branchIds ?? [])];
                if (selectedIds.length > 0) {
                        const selected = await executor.select({ id: branches.id }).from(branches)
                                .where(and(eq(branches.tenantId, resolvedTenantId), inArray(branches.id, selectedIds)));
                        if (selected.length !== selectedIds.length) throw new Error("Branch access crosses tenant boundaries");
                }

                // Delete existing access records
                await executor
                        .delete(userBranchAccess)
                        .where(eq(userBranchAccess.userId, userId));

                if (accessScope === "all_branches") {
                        // Insert single record with null branchId
                        await executor.insert(userBranchAccess).values({
                                userId,
                                branchId: null,
                                accessScope: "all_branches",
                                tenantId: resolvedTenantId,
                        });
                } else if (selectedIds.length > 0) {
                        const records = selectedIds.map((branchId) => ({
                                userId,
                                branchId,
                                accessScope: "selected_branches" as const,
                                tenantId: resolvedTenantId,
                        }));
                        await executor.insert(userBranchAccess).values(records);
                } else {
                        // A branchless account still needs an unambiguous tenant identity.
                        await executor.insert(userBranchAccess).values({
                                userId,
                                branchId: null,
                                accessScope: "selected_branches",
                                tenantId: resolvedTenantId,
                        });
                }
        }

        async updateUserLastLogin(id: string): Promise<void> {
                await db
                        .update(users)
                        .set({ lastLoginAt: new Date() })
                        .where(eq(users.id, id));
        }

        async updateUserPassword(id: string, passwordHash: string): Promise<void> {
                await db
                        .update(users)
                        .set({
                                password: passwordHash,
                                mustChangePassword: false,
                                updatedAt: new Date(),
                        })
                        .where(eq(users.id, id));
        }

        async resetUserPassword(
                id: string,
                passwordHash: string,
                _adminId: string,
        ): Promise<void> {
                await db
                        .update(users)
                        .set({
                                password: passwordHash,
                                mustChangePassword: true,
                                updatedAt: new Date(),
                        })
                        .where(eq(users.id, id));
        }

        async logActivity(log: ActivityLogInput, executor: DbExecutor = db): Promise<ActivityLog> {
                return this.createActivityLog(log, executor);
        }

        // People management (identity anchor)
        async getPeople(): Promise<Person[]> {
                return db.select().from(people).orderBy(desc(people.createdAt));
        }

        async getPerson(id: string): Promise<Person | undefined> {
                const [person] = await db
                        .select()
                        .from(people)
                        .where(eq(people.id, id));
                return person || undefined;
        }

        async getPersonByEmail(email: string): Promise<Person | undefined> {
                const [person] = await db
                        .select()
                        .from(people)
                        .where(eq(people.email, email));
                return person || undefined;
        }

        async getPersonWithAccess(
                id: string,
        ): Promise<PersonWithAccess | undefined> {
                const person = await this.getPerson(id);
                if (!person) return undefined;

                const accessPolicy = await this.getAccessPolicy(id);
                const employee =
                        person.personType === "EMPLOYEE"
                                ? await db
                                                .select()
                                                .from(employees)
                                                .where(eq(employees.personId, id))
                                                .then((rows) => rows[0])
                                : undefined;

                return {
                        ...person,
                        accessPolicy,
                        employee,
                };
        }

        async createPerson(person: InsertPerson): Promise<Person> {
                const [newPerson] = await db.insert(people).values(person).returning();
                return newPerson;
        }

        async updatePerson(
                id: string,
                person: Partial<InsertPerson>,
        ): Promise<Person> {
                const [updatedPerson] = await db
                        .update(people)
                        .set({ ...person, updatedAt: new Date() })
                        .where(eq(people.id, id))
                        .returning();
                return updatedPerson;
        }

        async deletePerson(id: string): Promise<void> {
                await db.delete(people).where(eq(people.id, id));
        }

        async checkPinFingerprintExists(
                fingerprint: string,
                excludePersonId?: string,
        ): Promise<boolean> {
                const query = db
                        .select()
                        .from(people)
                        .where(eq(people.timeclockPinFingerprint, fingerprint));
                const results = await query;
                if (excludePersonId) {
                        return results.some((p) => p.id !== excludePersonId);
                }
                return results.length > 0;
        }

        async setPersonPin(
                personId: string,
                pinHash: string,
                pinFingerprint: string,
        ): Promise<void> {
                await db
                        .update(people)
                        .set({
                                timeclockPinHash: pinHash,
                                timeclockPinFingerprint: pinFingerprint,
                                timeclockPinSetAt: new Date(),
                                updatedAt: new Date(),
                        })
                        .where(eq(people.id, personId));
        }

        // Access policies
        async getAccessPolicy(personId: string): Promise<AccessPolicy | undefined> {
                const [policy] = await db
                        .select()
                        .from(accessPolicies)
                        .where(eq(accessPolicies.personId, personId));
                return policy || undefined;
        }

        async createAccessPolicy(
                policy: InsertAccessPolicy,
        ): Promise<AccessPolicy> {
                const [newPolicy] = await db
                        .insert(accessPolicies)
                        .values(policy)
                        .returning();
                return newPolicy;
        }

        async updateAccessPolicy(
                personId: string,
                policy: UpdateAccessPolicy,
        ): Promise<AccessPolicy> {
                const [updatedPolicy] = await db
                        .update(accessPolicies)
                        .set({ ...policy, updatedAt: new Date() })
                        .where(eq(accessPolicies.personId, personId))
                        .returning();
                return updatedPolicy;
        }

        async deleteAccessPolicy(personId: string): Promise<void> {
                await db
                        .delete(accessPolicies)
                        .where(eq(accessPolicies.personId, personId));
        }

        // Module overrides
        async getModuleOverrides(userId: string, tenantId: string): Promise<UserModuleOverride[]> {
                return db
                        .select()
                        .from(userModuleOverrides)
                        .where(and(eq(userModuleOverrides.userId, userId), eq(userModuleOverrides.tenantId, tenantId)));
        }

        async getModuleOverridesByTenant(
                tenantId: string,
        ): Promise<UserModuleOverride[]> {
                return db
                        .select()
                        .from(userModuleOverrides)
                        .where(eq(userModuleOverrides.tenantId, tenantId));
        }

        async setModuleOverrides(
                userId: string,
                tenantId: string,
                overrides: Omit<InsertUserModuleOverride, "tenantId" | "userId">[],
                updatedBy: string,
        ): Promise<UserModuleOverride[]> {
                return db.transaction(async (tx) => {
                        // The selection may be empty, so lock its identity before replacing it.
                        await tx.execute(
                                sql`SELECT pg_advisory_xact_lock(hashtextextended(${`module-overrides:${tenantId}:${userId}`}::text, 0))`,
                        );
                        await tx
                                .delete(userModuleOverrides)
                                .where(and(eq(userModuleOverrides.userId, userId), eq(userModuleOverrides.tenantId, tenantId)));
                        if (overrides.length === 0) return [];
                        const rows = overrides.map((o) => ({
                                ...o,
                                tenantId,
                                userId,
                                updatedBy,
                        }));
                        return tx.insert(userModuleOverrides).values(rows).returning();
                });
        }

        async deleteModuleOverrides(userId: string, tenantId?: string): Promise<void> {
                if (tenantId) {
                        await this.setModuleOverrides(userId, tenantId, [], userId);
                        return;
                }
                // Whole-user removal is a legacy internal path; API clearing supplies a park group above.
                await db
                        .delete(userModuleOverrides)
                        .where(and(eq(userModuleOverrides.userId, userId), tenantId ? eq(userModuleOverrides.tenantId, tenantId) : undefined));
        }

        async getBranches(): Promise<Branch[]> {
                return db.select().from(branches).orderBy(desc(branches.createdAt));
        }

        async getBranch(id: string): Promise<Branch | undefined> {
                const [branch] = await db
                        .select()
                        .from(branches)
                        .where(eq(branches.id, id));
                return branch || undefined;
        }

        /** `grantToUserId`: a manager of selected branches who adds one is given it (SCRUM-1133). */
        async createBranch(branch: InsertBranch, grantToUserId?: string): Promise<Branch> {
                return db.transaction(async (tx) => {
                        await tx.execute(
                                sql`SELECT pg_advisory_xact_lock(hashtextextended(${branch.tenantId}::text, 0))`,
                        );
                        const existingBranchColors = await tx
                                .select({ calendarColor: branches.calendarColor })
                                .from(branches)
                                .where(eq(branches.tenantId, branch.tenantId));
                        const calendarColor = getNextBirthdayBranchColor(
                                branch.name,
                                existingBranchColors.map((existing) => existing.calendarColor),
                        );
                        const [newBranch] = await tx
                                .insert(branches)
                                .values({ ...branch, calendarColor })
                                .returning();
                        if (grantToUserId) {
                                await tx.insert(userBranchAccess).values({
                                        tenantId: branch.tenantId,
                                        userId: grantToUserId,
                                        branchId: newBranch.id,
                                        accessScope: "selected_branches",
                                });
                        }
                        return newBranch;
                });
        }

        async updateBranch(
                id: string,
                branch: Partial<InsertBranch> & {
                        coreBranchId?: string | null;
                        coreSyncStatus?: "PENDING" | "SUCCESS" | "FAILED" | "APP_ONLY" | null;
                        coreSyncedAt?: Date | null;
                        coreSyncError?: string | null;
                },
        ): Promise<Branch> {
                const [updatedBranch] = await db
                        .update(branches)
                        .set(branch)
                        .where(eq(branches.id, id))
                        .returning();
                return updatedBranch;
        }

        async deleteBranch(id: string): Promise<void> {
                await db.delete(branches).where(eq(branches.id, id));
        }

        // Operators management
        async getOperators(): Promise<Operator[]> {
                return db.select().from(operators).orderBy(operators.name);
        }

        async getOperator(id: string): Promise<Operator | undefined> {
                const [operator] = await db
                        .select()
                        .from(operators)
                        .where(eq(operators.id, id));
                return operator;
        }

        async createOperator(operator: InsertOperator): Promise<Operator> {
                const [created] = await db
                        .insert(operators)
                        .values(operator)
                        .returning();
                return created;
        }

        async updateOperator(
                id: string,
                operator: Partial<InsertOperator>,
        ): Promise<Operator> {
                const [updated] = await db
                        .update(operators)
                        .set({ ...operator, updatedAt: new Date() })
                        .where(eq(operators.id, id))
                        .returning();
                return updated;
        }

        async deleteOperator(id: string): Promise<void> {
                await db.delete(operators).where(eq(operators.id, id));
        }

        async getBranchesByOperator(operatorId: string): Promise<Branch[]> {
                return db
                        .select()
                        .from(branches)
                        .where(eq(branches.operatorId, operatorId))
                        .orderBy(branches.name);
        }

        async assignBranchesToOperator(
                operatorId: string | null,
                branchIds: string[],
        ): Promise<void> {
                if (branchIds.length === 0) return;
                await db
                        .update(branches)
                        .set({ operatorId, updatedAt: new Date() })
                        .where(inArray(branches.id, branchIds));
        }

        async getUsersByOperator(operatorId: string): Promise<User[]> {
                return db
                        .select()
                        .from(users)
                        .where(eq(users.operatorId, operatorId))
                        .orderBy(users.fullName);
        }

        async assignUsersToOperator(
                operatorId: string | null,
                userIds: string[],
        ): Promise<void> {
                if (userIds.length === 0) return;
                await db
                        .update(users)
                        .set({ operatorId, updatedAt: new Date() })
                        .where(inArray(users.id, userIds));
        }

        // Templates are each park group's own (S2-17b round 6, migration 0008;
        // server/lib/documentParkGroups.ts). The reads below take the park group.
        async getTemplates(tenantId: string): Promise<Template[]> {
                return db
                        .select()
                        .from(templates)
                        .where(and(eq(templates.status, "active"), documentOwnedBy(templates.tenantId, tenantId)))
                        .orderBy(desc(templates.updatedAt));
        }

        async getTemplatesWithAssignments(tenantId: string): Promise<
                { template: Template; assignments: TemplateAssignment[] }[]
        > {
                const allTemplates = await db
                        .select()
                        .from(templates)
                        .where(documentOwnedBy(templates.tenantId, tenantId))
                        .orderBy(desc(templates.updatedAt));
                const templateIds = allTemplates.map((t) => t.id);
                const allAssignments = templateIds.length > 0
                        ? await db.select().from(templateAssignments)
                                .where(inArray(templateAssignments.templateId, templateIds))
                        : [];

                return allTemplates.map((template) => ({
                        template,
                        assignments: allAssignments.filter(
                                (a) => a.templateId === template.id,
                        ),
                }));
        }

        async getTemplatesForBranch(tenantId: string, branchId?: string): Promise<Template[]> {
                if (!branchId) {
                        return this.getTemplates(tenantId);
                }

                const assignments = await this.getTemplateAssignments(
                        undefined,
                        branchId,
                        tenantId,
                );
                if (assignments.length === 0) return [];

                const templateIds = assignments.map((a) => a.templateId);
                return db
                        .select()
                        .from(templates)
                        .where(
                                and(
                                        inArray(templates.id, templateIds),
                                        eq(templates.status, "active"),
                                        documentOwnedBy(templates.tenantId, tenantId),
                                ),
                        )
                        .orderBy(desc(templates.updatedAt));
        }

        /** Any park group's template, by id — for a contract reading the template it was made from. */
        async getTemplate(id: string): Promise<Template | undefined> {
                const [template] = await db
                        .select()
                        .from(templates)
                        .where(eq(templates.id, id));
                return template || undefined;
        }

        /** The park group's own template, or nothing — another park group's is the same as none. */
        async getTemplateInParkGroup(id: string, tenantId: string): Promise<Template | undefined> {
                const [template] = await db
                        .select()
                        .from(templates)
                        .where(and(eq(templates.id, id), documentOwnedBy(templates.tenantId, tenantId)));
                return template || undefined;
        }

        async createTemplate(template: InsertTemplate): Promise<Template> {
                const [newTemplate] = await db
                        .insert(templates)
                        .values({
                                ...template,
                                version: 1,
                        })
                        .returning();
                return newTemplate;
        }

        async updateTemplate(
                id: string,
                template: Partial<InsertTemplate>,
        ): Promise<Template> {
                const existing = await this.getTemplate(id);
                if (!existing) {
                        throw new Error("Template not found");
                }

                const [updatedTemplate] = await db
                        .update(templates)
                        .set({
                                ...template,
                                version: existing.version + 1,
                                updatedAt: new Date(),
                        })
                        .where(eq(templates.id, id))
                        .returning();
                return updatedTemplate;
        }

        async forkTemplate(
                id: string,
                forBranchId: string,
                userId: string,
        ): Promise<Template> {
                const existing = await this.getTemplate(id);
                if (!existing) {
                        throw new Error("Template not found");
                }

                const [forkedTemplate] = await db
                        .insert(templates)
                        .values({
                                // A fork is its original's park group's (round 6).
                                tenantId: existing.tenantId,
                                name: `${existing.name} (Fork)`,
                                htmlBody: existing.htmlBody,
                                status: "active",
                                forkedFromTemplateId: id,
                                headerShowLogo: existing.headerShowLogo,
                                headerShowAddress: existing.headerShowAddress,
                                headerAlignment: existing.headerAlignment,
                                createdBy: userId,
                                updatedBy: userId,
                        })
                        .returning();

                await this.createTemplateAssignment({
                        templateId: forkedTemplate.id,
                        branchId: forBranchId,
                        isDefaultForBranch: false,
                        assignedBy: userId,
                });

                return forkedTemplate;
        }

        async deleteTemplate(id: string): Promise<void> {
                await db
                        .delete(templateAssignments)
                        .where(eq(templateAssignments.templateId, id));
                await db.delete(templates).where(eq(templates.id, id));
        }

        /** The park group's active templates: "the last active template" is the park group's last. */
        async countActiveTemplates(tenantId: string): Promise<number> {
                const result = await db
                        .select({ count: sql<number>`count(*)::int` })
                        .from(templates)
                        .where(and(eq(templates.status, "active"), documentOwnedBy(templates.tenantId, tenantId)));
                return result[0]?.count ?? 0;
        }

        /** With `tenantId`, only the assignments of that park group's own templates. */
        async getTemplateAssignments(
                templateId?: string,
                branchId?: string,
                tenantId?: string,
        ): Promise<TemplateAssignment[]> {
                const conditions = [
                        templateId ? eq(templateAssignments.templateId, templateId) : undefined,
                        branchId ? eq(templateAssignments.branchId, branchId) : undefined,
                        tenantId
                                ? exists(db.select({ one: sql`1` }).from(templates).where(and(
                                        eq(templates.id, templateAssignments.templateId),
                                        documentOwnedBy(templates.tenantId, tenantId),
                                )))
                                : undefined,
                ].filter((c) => c !== undefined);
                return conditions.length > 0
                        ? db.select().from(templateAssignments).where(and(...conditions))
                        : db.select().from(templateAssignments);
        }

        async createTemplateAssignment(
                assignment: InsertTemplateAssignment,
        ): Promise<TemplateAssignment> {
                const [newAssignment] = await db
                        .insert(templateAssignments)
                        .values(assignment)
                        .returning();
                return newAssignment;
        }

        async deleteTemplateAssignment(
                templateId: string,
                branchId: string,
        ): Promise<void> {
                await db
                        .delete(templateAssignments)
                        .where(
                                and(
                                        eq(templateAssignments.templateId, templateId),
                                        eq(templateAssignments.branchId, branchId),
                                ),
                        );
        }

        async getTemplateContractCount(templateId: string): Promise<number> {
                const result = await db
                        .select({ count: sql<number>`count(*)::int` })
                        .from(contractInstances)
                        .where(eq(contractInstances.templateId, templateId));
                return result[0]?.count ?? 0;
        }

        async getEmployees(): Promise<Employee[]> {
                return db.select().from(employees).orderBy(desc(employees.createdAt));
        }

        async getEmployeesWithAccess(): Promise<EmployeeWithAccess[]> {
                const rows = await db
                        .select({
                                employee: employees,
                                accessPolicy: accessPolicies,
                        })
                        .from(employees)
                        .leftJoin(people, eq(employees.personId, people.id))
                        .leftJoin(accessPolicies, eq(people.id, accessPolicies.personId))
                        .orderBy(desc(employees.createdAt));

                // Get all signed contracts for quick lookup
                const signedContracts = await db
                        .select({ employeeId: contractInstances.employeeId })
                        .from(contractInstances)
                        .where(
                                and(
                                        eq(contractInstances.signingStatus, "signed"),
                                        isNull(contractInstances.archivedAt),
                                ),
                        );

                const employeesWithSignedContract = new Set(
                        signedContracts.map((c) => c.employeeId),
                );

                return rows.map(({ employee, accessPolicy }) => {
                        let accessSummary: AccessSummary | null = null;

                        if (accessPolicy) {
                                const modules = accessPolicy.modules as {
                                        core: boolean;
                                        hr: boolean;
                                        studio: boolean;
                                        events?: boolean;
                                        ops?: boolean;
                                        setup?: boolean;
                                };
                                accessSummary = {
                                        accessLevel: accessPolicy.accessLevel as
                                                | "STAFF"
                                                | "MANAGER"
                                                | "ADMIN",
                                        modules: {
                                                core: modules?.core ?? false,
                                                hr: modules?.hr ?? false,
                                                studio: modules?.studio ?? false,
                                                events: modules?.events ?? false,
                                                ops: modules?.ops ?? false,
                                                setup: modules?.setup ?? false,
                                        },
                                        branchScope: accessPolicy.branchScope as "ALL" | "SELECTED",
                                        coreAccountEnabled: accessPolicy.coreAccountEnabled,
                                        coreUserId: accessPolicy.coreUserId,
                                };
                        }

                        return {
                                ...employee,
                                accessSummary,
                                hasSignedContract: employeesWithSignedContract.has(employee.id),
                        };
                });
        }

        async getEmployee(id: string): Promise<Employee | undefined> {
                const [employee] = await db
                        .select()
                        .from(employees)
                        .where(eq(employees.id, id));
                return employee || undefined;
        }

        async getEmployeeInTenant(
                id: string,
                tenantId: string,
        ): Promise<Employee | undefined> {
                const [employee] = await db
                        .select()
                        .from(employees)
                        .where(
                                and(
                                        eq(employees.id, id),
                                        eq(employees.tenantId, tenantId),
                                ),
                        );
                return employee || undefined;
        }

        async getEmployeeByUserId(userId: string): Promise<Employee | undefined> {
                const [employee] = await db
                        .select()
                        .from(employees)
                        .where(eq(employees.userId, userId));
                return employee || undefined;
        }

        async getEmployeesByPersonId(personId: string): Promise<Employee[]> {
                return await db
                        .select()
                        .from(employees)
                        .where(eq(employees.personId, personId));
        }

        async getEmployeesTransferredFromBranch(
                branchId: string,
                afterDate: string,
        ): Promise<Employee[]> {
                // Find employees who have a branch_transfer record FROM this branch where the effective date is after the given date
                // This means the transfer hasn't taken effect yet for the date being viewed
                const transferRecords = await db
                        .select({
                                employeeId: employeeChanges.employeeId,
                        })
                        .from(employeeChanges)
                        .where(
                                and(
                                        eq(employeeChanges.changeType, "branch_transfer"),
                                        eq(employeeChanges.oldBranchId, branchId),
                                        sql`${employeeChanges.effectiveDate}::date > ${afterDate}::date`,
                                ),
                        );

                if (transferRecords.length === 0) {
                        return [];
                }

                const employeeIds = transferRecords.map((r) => r.employeeId);
                return await db
                        .select()
                        .from(employees)
                        .where(inArray(employees.id, employeeIds));
        }

        async getEmployeePendingTransfer(
                employeeId: string,
        ): Promise<{
                oldBranchId: string;
                newBranchId: string;
                effectiveDate: string;
        } | null> {
                // Find the most recent branch transfer record for this employee
                const [transfer] = await db
                        .select({
                                oldBranchId: employeeChanges.oldBranchId,
                                newBranchId: employeeChanges.newBranchId,
                                effectiveDate: employeeChanges.effectiveDate,
                        })
                        .from(employeeChanges)
                        .where(
                                and(
                                        eq(employeeChanges.employeeId, employeeId),
                                        eq(employeeChanges.changeType, "branch_transfer"),
                                        isNotNull(employeeChanges.oldBranchId),
                                        isNotNull(employeeChanges.newBranchId),
                                ),
                        )
                        .orderBy(desc(employeeChanges.effectiveDate))
                        .limit(1);

                if (
                        !transfer ||
                        !transfer.oldBranchId ||
                        !transfer.newBranchId ||
                        !transfer.effectiveDate
                ) {
                        return null;
                }

                // Format effectiveDate as yyyy-MM-dd string
                const effectiveDateStr =
                        transfer.effectiveDate instanceof Date
                                ? transfer.effectiveDate.toISOString().split("T")[0]
                                : String(transfer.effectiveDate).split("T")[0];

                return {
                        oldBranchId: transfer.oldBranchId,
                        newBranchId: transfer.newBranchId,
                        effectiveDate: effectiveDateStr,
                };
        }

        async createEmployee(employee: InsertEmployee): Promise<Employee> {
                // SCRUM-1036: a new employee takes the place after the last in
                // their park group, not place 0 shared with everyone. A caller
                // that sets a place keeps it.
                let displayOrder = employee.displayOrder;
                if (displayOrder === undefined || displayOrder === null) {
                        const [last] = await db
                                .select({ max: sql<number | null>`max(${employees.displayOrder})` })
                                .from(employees)
                                .where(eq(employees.tenantId, employee.tenantId));
                        displayOrder = (last?.max ?? -1) + 1;
                }
                const [newEmployee] = await db
                        .insert(employees)
                        .values({ ...employee, displayOrder })
                        .returning();
                return newEmployee;
        }

        async updateEmployee(
                id: string,
                employee: Partial<InsertEmployee>,
                executor: DbExecutor = db,
        ): Promise<Employee> {
                const [updatedEmployee] = await executor
                        .update(employees)
                        .set(employee)
                        .where(eq(employees.id, id))
                        .returning();
                return updatedEmployee;
        }

        async clearActivityLogEmployeeReferences(
                employeeId: string,
        ): Promise<void> {
                // Set employee_id to NULL in activity_log to preserve history but allow employee deletion
                await db
                        .update(activityLog)
                        .set({ employeeId: null })
                        .where(eq(activityLog.employeeId, employeeId));
        }

        async reorderEmployees(orderedIds: string[], tenantId: string): Promise<void> {
                for (let i = 0; i < orderedIds.length; i++) {
                        await db
                                .update(employees)
                                .set({ displayOrder: i })
                                .where(and(eq(employees.id, orderedIds[i]), eq(employees.tenantId, tenantId)));
                }
        }

        async getContracts(): Promise<ContractInstance[]> {
                return db
                        .select()
                        .from(contractInstances)
                        .orderBy(desc(contractInstances.createdAt));
        }

        async getContract(id: string): Promise<ContractInstance | undefined> {
                const [contract] = await db
                        .select()
                        .from(contractInstances)
                        .where(eq(contractInstances.id, id));
                return contract || undefined;
        }

        async getContractBySigningToken(
                token: string,
        ): Promise<ContractInstance | undefined> {
                const [contract] = await db
                        .select()
                        .from(contractInstances)
                        .where(eq(contractInstances.signingToken, token));
                return contract || undefined;
        }

        async createContract(
                contract: InsertContractInstance,
        ): Promise<ContractInstance> {
                const [newContract] = await db
                        .insert(contractInstances)
                        .values(contract)
                        .returning();
                return newContract;
        }

        async updateContract(
                id: string,
                contract: Partial<ContractInstance>,
        ): Promise<ContractInstance> {
                const [updatedContract] = await db
                        .update(contractInstances)
                        .set(contract)
                        .where(eq(contractInstances.id, id))
                        .returning();
                return updatedContract;
        }

        /**
         * One transaction (SCRUM-794): the rows that name the contract keep
         * their place without the link, then the contract goes, or nothing
         * does. On the caller's transaction when one is given.
         */
        async deleteContract(id: string, executor?: DbExecutor): Promise<void> {
                const work = async (tx: DbExecutor) => {
                        // Nullify contractInstanceId in activity log for this contract
                        await tx
                                .update(activityLog)
                                .set({ contractInstanceId: null })
                                .where(eq(activityLog.contractInstanceId, id));
                        // Nullify contractInstanceId in attention items for this contract
                        await tx
                                .update(attentionItems)
                                .set({ contractInstanceId: null })
                                .where(eq(attentionItems.contractInstanceId, id));
                        // The staff movement that made it (Onboard Again's) stays, without the link.
                        await tx
                                .update(employeeChanges)
                                .set({ contractInstanceId: null })
                                .where(eq(employeeChanges.contractInstanceId, id));
                        // A planned employment's contract (the foreign key sets it null too).
                        await tx
                                .update(employeeEngagements)
                                .set({ contractInstanceId: null })
                                .where(eq(employeeEngagements.contractInstanceId, id));
                        // Delete the contract
                        await tx.delete(contractInstances).where(eq(contractInstances.id, id));
                };
                if (executor) return work(executor);
                await db.transaction((tx) => work(tx));
        }

        async archiveContract(id: string): Promise<ContractInstance> {
                const [archivedContract] = await db
                        .update(contractInstances)
                        .set({ archivedAt: new Date() })
                        .where(eq(contractInstances.id, id))
                        .returning();
                return archivedContract;
        }

        async getContractsForEmployee(
                employeeId: string,
        ): Promise<ContractInstance[]> {
                return db
                        .select()
                        .from(contractInstances)
                        .where(eq(contractInstances.employeeId, employeeId))
                        .orderBy(desc(contractInstances.createdAt));
        }

        async getActiveContractForEmployee(
                employeeId: string,
        ): Promise<ContractInstance | undefined> {
                const [contract] = await db
                        .select()
                        .from(contractInstances)
                        .where(
                                and(
                                        eq(contractInstances.employeeId, employeeId),
                                        eq(contractInstances.status, "active"),
                                ),
                        );
                return contract || undefined;
        }

        async supersedeActiveContract(
                employeeId: string,
                newActiveContractId: string,
        ): Promise<void> {
                // Find any active contracts for this employee (excluding the new one)
                const activeContracts = await db
                        .select()
                        .from(contractInstances)
                        .where(
                                and(
                                        eq(contractInstances.employeeId, employeeId),
                                        eq(contractInstances.status, "active"),
                                ),
                        );

                // Mark all existing active contracts as superseded
                for (const contract of activeContracts) {
                        if (contract.id !== newActiveContractId) {
                                await db
                                        .update(contractInstances)
                                        .set({ status: "superseded" })
                                        .where(eq(contractInstances.id, contract.id));
                        }
                }
        }

        async getEmployeeChanges(employeeId: string): Promise<EmployeeChange[]> {
                return db
                        .select()
                        .from(employeeChanges)
                        .where(eq(employeeChanges.employeeId, employeeId))
                        .orderBy(desc(employeeChanges.effectiveDate));
        }

        async createEmployeeChange(
                change: InsertEmployeeChange,
                executor: DbExecutor = db,
        ): Promise<EmployeeChange> {
                const [newChange] = await executor
                        .insert(employeeChanges)
                        .values(change)
                        .returning();
                return newChange;
        }

        async updateEmployeeChange(
                id: string,
                change: Partial<EmployeeChange>,
        ): Promise<EmployeeChange> {
                const [updatedChange] = await db
                        .update(employeeChanges)
                        .set(change)
                        .where(eq(employeeChanges.id, id))
                        .returning();
                return updatedChange;
        }

        // ============================================
        // SETTINGS, PER PARK GROUP (S2-17b rounds 4a and 4b)
        // ============================================
        // server/lib/parkGroupSettings.ts says why and what. `tenantId` is the
        // park group the caller acts for. Reading, null means the app knows
        // none, which reads the default park group's set — what every caller
        // read before 0006. Saving, null is refused: a setting belongs to a
        // park group (`tenant_id` NOT NULL from 0007).

        /**
         * The default park group, on the app's own rule for its default tenant
         * (`getDefaultTenantId` in routes.ts) and migration 0006's: the tenant
         * with slug `default`; else, where the database holds exactly one park
         * group, that one; else null. Unlike `getDefaultTenantId` it never
         * makes a tenant and never picks one of several.
         */
        async getDefaultParkGroupId(): Promise<string | null> {
                if (defaultParkGroupCache) return defaultParkGroupCache;
                const [row] = await db
                        .select({ id: tenants.id })
                        .from(tenants)
                        .where(eq(tenants.slug, DEFAULT_TENANT_SLUG))
                        .limit(1);
                if (row) {
                        // Kept once found: the slug-`default` park group is never renamed or removed.
                        defaultParkGroupCache = row.id;
                        return row.id;
                }
                // Not kept: a second park group can be added, and then there is no only one.
                const only = await db.select({ id: tenants.id }).from(tenants).limit(2);
                return only.length === 1 ? only[0].id : null;
        }

        /** The rows a park group may read for `key` (or for every key), best first per key. */
        private async readableSettings(
                tenantId: string | null,
                key?: string,
        ): Promise<Setting[]> {
                const defaultParkGroup = await this.getDefaultParkGroupId();
                const reader = tenantId ?? defaultParkGroup;
                const parkGroups = [...new Set([reader, defaultParkGroup].filter((id): id is string => !!id))];
                const rows = await db
                        .select()
                        .from(settings)
                        .where(and(
                                key === undefined ? undefined : eq(settings.key, key),
                                parkGroups.length > 0
                                        ? or(inArray(settings.tenantId, parkGroups), isNull(settings.tenantId))
                                        : isNull(settings.tenantId),
                        ));
                const best = new Map<string, { row: Setting; rank: number }>();
                for (const row of rows) {
                        const rank = settingsReadRank(row.tenantId, reader, defaultParkGroup);
                        if (rank === null) continue;
                        const held = best.get(row.key);
                        if (!held || rank < held.rank) best.set(row.key, { row, rank });
                }
                return [...best.values()].map(({ row }) => row);
        }

        async getSettings(tenantId: string | null): Promise<Setting[]> {
                return this.readableSettings(tenantId);
        }

        async getSetting(key: string, tenantId: string | null): Promise<Setting | undefined> {
                const [setting] = await this.readableSettings(tenantId, key);
                return setting;
        }

        /**
         * Save one setting for a park group: its own row for the key, made or
         * updated. Every park group saves its own (round 4b); the default park
         * group's row for the same key is never touched by another park group's
         * save. A caller with no park group gets a SettingsWriteRefusedError
         * (403), which routes answer in words.
         */
        async upsertSetting(setting: SettingInput, tenantId: string | null): Promise<Setting> {
                const [saved] = await this.upsertSettings([setting], tenantId);
                return saved;
        }

        /**
         * Save several settings for a park group as ONE transaction (the round
         * 4a review's note): either every key is saved or, when any one is
         * refused or fails, none is — a save never leaves the earlier keys of a
         * form written and the later ones not.
         *
         * Works whichever uniques the table carries: the (tenant_id, key) one
         * alone (0007), or the old one on `key` beside it (a database 0007 has
         * not reached). The insert names no conflict target, so a row either
         * unique would refuse is found and answered, never a 500: the park
         * group's own row is updated (someone saved the same key a moment
         * earlier), and another park group's row under the old unique is the
         * worded refusal `settings_key_held`.
         */
        async upsertSettings(rows: SettingInput[], tenantId: string | null): Promise<Setting[]> {
                if (!settingsWritableBy(tenantId)) {
                        throw new SettingsWriteRefusedError(SETTINGS_NO_PARK_GROUP_REFUSAL, 403);
                }
                const owner: string = tenantId;
                // A row with no park group (only a release before 4a wrote one, and
                // 0007 placed them all) is the default park group's to claim.
                const claimsUnplaced = owner === (await this.getDefaultParkGroupId());
                // Saved in key order, so two saves of overlapping keys at once take
                // their row locks in the same order and never deadlock; answered in
                // the order asked.
                const order = rows.map((setting, i) => ({ setting, i }))
                        .sort((a, b) => String(a.setting.key).localeCompare(String(b.setting.key)));
                return db.transaction(async (tx) => {
                        const saved: Setting[] = new Array(rows.length);
                        for (const { setting, i } of order) {
                                const keep = (row: Setting) => {
                                        saved[i] = row;
                                };
                                const own = async () => {
                                        const [row] = await tx
                                                .select()
                                                .from(settings)
                                                .where(and(
                                                        eq(settings.key, setting.key),
                                                        claimsUnplaced
                                                                ? or(eq(settings.tenantId, owner), isNull(settings.tenantId))
                                                                : eq(settings.tenantId, owner),
                                                ))
                                                .orderBy(sql`${settings.tenantId} nulls last`)
                                                .limit(1);
                                        return row;
                                };
                                const update = async (id: string) => {
                                        const [updated] = await tx
                                                .update(settings)
                                                .set({ value: setting.value, tenantId: owner, updatedAt: new Date() })
                                                .where(eq(settings.id, id))
                                                .returning();
                                        return updated;
                                };
                                const existing = await own();
                                if (existing) {
                                        keep(await update(existing.id));
                                        continue;
                                }
                                const [inserted] = await tx
                                        .insert(settings)
                                        .values({ key: setting.key, value: setting.value, tenantId: owner })
                                        .onConflictDoNothing()
                                        .returning();
                                if (inserted) {
                                        keep(inserted);
                                        continue;
                                }
                                // Someone saved the same key for this park group at the same
                                // moment, or another park group's row holds it under the old
                                // unique (a database 0007 has not reached).
                                const raced = await own();
                                if (raced) {
                                        keep(await update(raced.id));
                                        continue;
                                }
                                throw new SettingsWriteRefusedError(SETTINGS_KEY_HELD_REFUSAL);
                        }
                        return saved;
                });
        }

        /**
         * SCRUM-1094: a park group's OWN value for a key, never the default park
         * group's in its place (`getSetting` falls back to the default's row; a
         * per-park switch such as `beo_record_view` must not). Null with no row.
         */
        async getOwnSettingValue(key: string, tenantId: string): Promise<string | null> {
                const [row] = await db
                        .select({ value: settings.value })
                        .from(settings)
                        .where(and(eq(settings.tenantId, tenantId), eq(settings.key, key)))
                        .limit(1);
                return row?.value ?? null;
        }

        /**
         * SCRUM-1094: read and change a park group's own value for a key as one
         * step: one change at a time per park group and key (a transaction lock),
         * so two people changing two parts of the value at once are both kept.
         * `change` gets the stored value (null with no row) and answers the value
         * to store; the stored value is answered. SCRUM-1137: `then`, when given,
         * runs in the same transaction after the write (the change's activity
         * row), so a change and its record are kept together or not at all.
         */
        async changeOwnSetting(key: string, tenantId: string, change: (stored: string | null) => string, then?: (tx: DbExecutor, stored: string | null, value: string) => Promise<void>): Promise<string> {
                return db.transaction(async (tx) => {
                        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${key}:${tenantId}`}))`);
                        const [row] = await tx
                                .select({ id: settings.id, value: settings.value })
                                .from(settings)
                                .where(and(eq(settings.tenantId, tenantId), eq(settings.key, key)))
                                .limit(1);
                        const value = change(row?.value ?? null);
                        if (!row) {
                                await tx.insert(settings).values({ key, value, tenantId });
                        } else {
                                await tx.update(settings).set({ value, updatedAt: new Date() }).where(eq(settings.id, row.id));
                        }
                        if (then) await then(tx, row?.value ?? null, value);
                        return value;
                });
        }

        async getActivityLogs(options?: {
                branchId?: string;
                branchIds?: string[];
                parkGroup?: ActivityParkGroup;
                employeeId?: string;
                contractInstanceId?: string;
                types?: ActivityType[];
                withheldTypes?: readonly ActivityType[];
                limit?: number;
                offset?: number;
                dateFrom?: Date;
                dateTo?: Date;
                search?: string;
        }): Promise<ActivityLog[]> {
                const limit = options?.limit ?? 20;
                const offset = options?.offset ?? 0;

                const conditions = this.buildActivityLogConditions(options);

                if (conditions.length > 0) {
                        return db
                                .select()
                                .from(activityLog)
                                .where(and(...conditions))
                                .orderBy(desc(activityLog.createdAt))
                                .limit(limit)
                                .offset(offset);
                }

                return db
                        .select()
                        .from(activityLog)
                        .orderBy(desc(activityLog.createdAt))
                        .limit(limit)
                        .offset(offset);
        }

        async getActivityLogCount(options?: {
                branchId?: string;
                branchIds?: string[];
                parkGroup?: ActivityParkGroup;
                employeeId?: string;
                contractInstanceId?: string;
                types?: ActivityType[];
                withheldTypes?: readonly ActivityType[];
                dateFrom?: Date;
                dateTo?: Date;
                search?: string;
        }): Promise<number> {
                const conditions = this.buildActivityLogConditions(options);

                const [result] = await db
                        .select({ count: sql<number>`count(*)::int` })
                        .from(activityLog)
                        .where(conditions.length > 0 ? and(...conditions) : undefined);

                return result?.count ?? 0;
        }

        private buildActivityLogConditions(options?: {
                branchId?: string;
                branchIds?: string[];
                parkGroup?: ActivityParkGroup;
                employeeId?: string;
                contractInstanceId?: string;
                types?: ActivityType[];
                withheldTypes?: readonly ActivityType[];
                dateFrom?: Date;
                dateTo?: Date;
                search?: string;
        }): any[] {
                const conditions: any[] = [];

                if (options?.branchId) {
                        conditions.push(eq(activityLog.branchId, options.branchId));
                }

                // SCRUM-1058: the entries a reader may not see (lib/activityPay.ts),
                // left out of the list, its count and its filters alike.
                if (options?.withheldTypes && options.withheldTypes.length > 0) {
                        conditions.push(notInArray(activityLog.activityType, [...options.withheldTypes]));
                }

                if (options?.branchIds !== undefined) {
                        conditions.push(options.branchIds.length > 0
                                ? inArray(activityLog.branchId, options.branchIds)
                                : sql`false`);
                }

                if (options?.parkGroup) {
                        conditions.push(activityParkGroupScope(options.parkGroup));
                }

                if (options?.employeeId) {
                        conditions.push(eq(activityLog.employeeId, options.employeeId));
                }

                if (options?.contractInstanceId) {
                        conditions.push(
                                eq(activityLog.contractInstanceId, options.contractInstanceId),
                        );
                }

                if (options?.types && options.types.length > 0) {
                        conditions.push(inArray(activityLog.activityType, options.types));
                }

                if (options?.dateFrom) {
                        conditions.push(gte(activityLog.createdAt, options.dateFrom));
                }

                if (options?.dateTo) {
                        conditions.push(lte(activityLog.createdAt, options.dateTo));
                }

                if (options?.search) {
                        conditions.push(
                                ilike(activityLog.summaryText, `%${options.search}%`),
                        );
                }

                return conditions;
        }

        async getActivitySummary(options?: {
                branchId?: string;
                branchIds?: string[];
                parkGroup?: ActivityParkGroup;
                sinceDays?: number;
                withheldTypes?: readonly ActivityType[];
        }): Promise<Record<string, number>> {
                const days = options?.sinceDays ?? 30;
                const sinceDate = new Date();
                sinceDate.setDate(sinceDate.getDate() - days);

                const employeeChangeTypes: ActivityType[] = [
                        "promotion",
                        "salary_change",
                        "incentive_change",
                        "employment_ended",
                ];

                const conditions = this.buildActivityLogConditions({
                        branchId: options?.branchId,
                        branchIds: options?.branchIds,
                        parkGroup: options?.parkGroup,
                        dateFrom: sinceDate,
                        types: employeeChangeTypes,
                        withheldTypes: options?.withheldTypes,
                });

                const results = await db
                        .select({
                                activityType: activityLog.activityType,
                                count: sql<number>`count(*)::int`,
                        })
                        .from(activityLog)
                        .where(and(...conditions))
                        .groupBy(activityLog.activityType);

                const summary: Record<string, number> = {
                        promotion: 0,
                        salary_change: 0,
                        incentive_change: 0,
                        employment_ended: 0,
                        total: 0,
                };

                for (const row of results) {
                        summary[row.activityType] = row.count;
                        summary.total += row.count;
                }

                return summary;
        }

        /**
         * Every row is written with its park group (S2-17b round 4a), on the
         * order migration 0006 backfilled the old ones: the branch's, else the
         * employee's, else the contract's employee's — what the row is about —
         * else the park group of the caller (`log.tenantId`, the session's,
         * which a route passes for a row about no branch, employee or
         * contract), else the user who did it where the app's strict placement
         * (`managedUserTenant` in routes.ts) places them — every access row
         * names one park group, every branch those rows name is that park
         * group's, and an operator admin's operator is that park group's too —
         * else the default park group (slug `default`, else the only park
         * group). So a row with no branch still shows in its own park group's
         * Activity Logbook.
         */
        async createActivityLog(log: ActivityLogInput, executor: DbExecutor = db): Promise<ActivityLog> {
                try {
                        const tenantId = sql`coalesce(
                                (select tenant_id from branches where id = ${log.branchId ?? null}),
                                (select tenant_id from employees where id = ${log.employeeId ?? null}),
                                (select e.tenant_id from contract_instances c join employees e on e.id = c.employee_id
                                  where c.id = ${log.contractInstanceId ?? null}),
                                ${log.tenantId ?? null}::uuid,
                                (select p.tenant_id from (
                                        select min(x.tenant_id::text)::uuid as tenant_id
                                          from user_branch_access x
                                          left join branches b on b.id = x.branch_id
                                         where x.user_id = ${log.createdBy ?? null}
                                        having count(distinct x.tenant_id) = 1
                                           and bool_and(x.branch_id is null or b.tenant_id is not distinct from x.tenant_id)
                                 ) p
                                 left join users u on u.id = ${log.createdBy ?? null}
                                 where u.role is distinct from 'operator_admin' or u.operator_id is null
                                    or exists (select 1 from operators o
                                                where o.id = u.operator_id and o.tenant_id = p.tenant_id)),
                                (select id from tenants where slug = ${DEFAULT_TENANT_SLUG}),
                                (select min(id::text)::uuid from tenants having count(*) = 1)
                        )`;
                        // SCRUM-648 — a row written inside a view-as window names who was really there.
                        const metadataJson = viewAsMetadata(log.metadataJson, currentViewAs());
                        const [newLog] = await executor
                                .insert(activityLog)
                                .values({ ...log, ...(metadataJson !== log.metadataJson ? { metadataJson } : {}), tenantId })
                                .returning();
                        return newLog;
                } catch (error) {
                        console.error("Failed to create activity log:", error);
                        throw error;
                }
        }

        async getAttentionItems(options?: {
                branchId?: string;
                scope?: AttentionReadScope;
                tenantId?: string;
                types?: AttentionType[];
                resolved?: boolean;
                limit?: number;
        }): Promise<AttentionItem[]> {
                const limit = options?.limit ?? 100;
                const showResolved = options?.resolved ?? false;

                const conditions = [];

                if (options?.scope) {
                        conditions.push(attentionReadScope(options.scope));
                }

                if (options?.tenantId) {
                        conditions.push(eq(attentionItems.tenantId, options.tenantId));
                }

                if (!showResolved) {
                        conditions.push(eq(attentionItems.status, "open"));
                }

                if (options?.branchId) {
                        conditions.push(eq(attentionItems.branchId, options.branchId));
                }

                if (options?.types && options.types.length > 0) {
                        conditions.push(inArray(attentionItems.type, options.types));
                }

                const query =
                        conditions.length > 0
                                ? db
                                                .select()
                                                .from(attentionItems)
                                                .where(and(...conditions))
                                                .orderBy(desc(attentionItems.createdAt))
                                                .limit(limit)
                                : db
                                                .select()
                                                .from(attentionItems)
                                                .orderBy(desc(attentionItems.createdAt))
                                                .limit(limit);

                return query;
        }

        async getAttentionItemCounts(
                branchId?: string,
                scope?: AttentionReadScope,
        ): Promise<{ total: number; high: number; medium: number; low: number }> {
                const conditions = [eq(attentionItems.status, "open")];

                if (branchId) {
                        conditions.push(eq(attentionItems.branchId, branchId));
                }
                if (scope) {
                        conditions.push(attentionReadScope(scope));
                }

                const results = await db
                        .select({
                                severity: attentionItems.severity,
                                count: sql<number>`count(*)::int`,
                        })
                        .from(attentionItems)
                        .where(and(...conditions))
                        .groupBy(attentionItems.severity);

                const counts = { total: 0, high: 0, medium: 0, low: 0 };

                for (const row of results) {
                        counts[row.severity as keyof typeof counts] = row.count;
                        counts.total += row.count;
                }

                return counts;
        }

        async createAttentionItem(
                item: InsertAttentionItem,
                executor: DbExecutor = db,
        ): Promise<AttentionItem> {
                const [newItem] = await executor
                        .insert(attentionItems)
                        .values(item)
                        .returning();
                return newItem;
        }

        /**
         * Resolve (`permanent`) or snooze (24 hours) one item. With `tenantId`,
         * only that park group's item: another park group's is left as it is and
         * nothing is answered (round 4b).
         */
        async resolveAttentionItem(
                id: string,
                userId: string,
                permanent = false,
                tenantId?: string,
        ): Promise<AttentionItem | undefined> {
                const now = new Date();
                const suppressUntil = permanent
                        ? new Date("2050-01-01T00:00:00.000Z")
                        : new Date(now.getTime() + 24 * 60 * 60 * 1000); // suppress for 24 hours
                const [resolved] = await db
                        .update(attentionItems)
                        .set({
                                status: "resolved",
                                resolvedAt: now,
                                resolvedBy: userId,
                                suppressUntil,
                                updatedAt: now,
                        })
                        .where(and(
                                eq(attentionItems.id, id),
                                tenantId ? eq(attentionItems.tenantId, tenantId) : undefined,
                        ))
                        .returning();
                return resolved;
        }

        async deleteAttentionItemsByType(
                type: AttentionType,
                employeeId?: string,
                executor: DbExecutor = db,
        ): Promise<void> {
                if (employeeId) {
                        await executor
                                .delete(attentionItems)
                                .where(
                                        and(
                                                eq(attentionItems.type, type),
                                                eq(attentionItems.employeeId, employeeId),
                                        ),
                                );
                } else {
                        await executor
                                .delete(attentionItems)
                                .where(eq(attentionItems.type, type));
                }
        }

        /**
         * Raise or refresh one rule's item for one entity — the app's upsert by
         * rule and entity, with the fingerprint deciding "unchanged".
         *
         * Per park group (S2-17b round 4b, H20): the item is looked for in the
         * park group that raises it (`item.tenantId`) and nowhere else, so one
         * park group's item is never updated, re-opened or counted for another.
         * And under a transaction-level advisory lock on that park group, rule
         * and entity, so two writers of the same item at once (the engine's run
         * and a route's trigger) make one row, never two.
         */
        async upsertAttentionItem(
                item: InsertAttentionItem & {
                        ruleKey: string;
                        entityKey: string;
                        fingerprint?: string;
                },
        ): Promise<{
                action: "created" | "updated" | "unchanged" | "suppressed";
                item: AttentionItem;
        }> {
                return db.transaction(async (tx) => {
                        await tx.execute(
                                sql`select pg_advisory_xact_lock(${ATTENTION_ITEM_LOCK_NAMESPACE}::int4, hashtext(${`${item.tenantId}|${item.ruleKey}|${item.entityKey}`}))`,
                        );
                        const now = new Date();

                        // Check for any existing item (open OR resolved) with the same rule+entity fingerprint
                        const [anyExisting] = await tx
                                .select()
                                .from(attentionItems)
                                .where(
                                        and(
                                                eq(attentionItems.tenantId, item.tenantId),
                                                eq(attentionItems.ruleKey, item.ruleKey),
                                                eq(attentionItems.entityKey, item.entityKey),
                                        ),
                                )
                                .orderBy(attentionItems.updatedAt)
                                .limit(1);

                        if (anyExisting) {
                                // If there's an open item, update it if fingerprint changed
                                if (anyExisting.status === "open") {
                                        if (anyExisting.fingerprint === item.fingerprint) {
                                                return { action: "unchanged" as const, item: anyExisting };
                                        }
                                        const [updated] = await tx
                                                .update(attentionItems)
                                                .set({
                                                        severity: item.severity,
                                                        title: item.title,
                                                        description: item.description,
                                                        dueDate: item.dueDate,
                                                        fingerprint: item.fingerprint,
                                                        updatedAt: now,
                                                })
                                                .where(eq(attentionItems.id, anyExisting.id))
                                                .returning();
                                        return { action: "updated" as const, item: updated };
                                }

                                // If it was resolved, check suppress_until — skip creation if within suppression window
                                if (anyExisting.status === "resolved") {
                                        const suppressUntil = (anyExisting as any)
                                                .suppressUntil as Date | null;
                                        if (suppressUntil && suppressUntil > now) {
                                                return { action: "suppressed" as const, item: anyExisting };
                                        }
                                        // Suppression window expired — re-open the item if the condition persists
                                        const [reopened] = await tx
                                                .update(attentionItems)
                                                .set({
                                                        status: "open",
                                                        severity: item.severity,
                                                        title: item.title,
                                                        description: item.description,
                                                        dueDate: item.dueDate,
                                                        fingerprint: item.fingerprint,
                                                        resolvedAt: null,
                                                        resolvedBy: null,
                                                        updatedAt: now,
                                                })
                                                .where(eq(attentionItems.id, anyExisting.id))
                                                .returning();
                                        return { action: "updated" as const, item: reopened };
                                }
                        }

                        const [newItem] = await tx
                                .insert(attentionItems)
                                .values({
                                        ...item,
                                        status: "open",
                                })
                                .returning();
                        return { action: "created" as const, item: newItem };
                });
        }

        /** The app's auto-resolve of one rule's item for one entity, in one park group only (round 4b). */
        async autoResolveAttentionItems(
                ruleKey: string,
                entityKey: string,
                tenantId: string,
        ): Promise<number> {
                const result = await db
                        .update(attentionItems)
                        .set({
                                status: "resolved",
                                resolvedAt: new Date(),
                                updatedAt: new Date(),
                        })
                        .where(
                                and(
                                        eq(attentionItems.tenantId, tenantId),
                                        eq(attentionItems.ruleKey, ruleKey),
                                        eq(attentionItems.entityKey, entityKey),
                                        eq(attentionItems.status, "open"),
                                ),
                        )
                        .returning();
                return result.length;
        }

        /** One entity's open items, in one park group only (round 4b). */
        async getOpenAttentionItemsForEntity(
                entityKey: string,
                tenantId: string,
        ): Promise<AttentionItem[]> {
                return db
                        .select()
                        .from(attentionItems)
                        .where(
                                and(
                                        eq(attentionItems.tenantId, tenantId),
                                        eq(attentionItems.entityKey, entityKey),
                                        eq(attentionItems.status, "open"),
                                ),
                        );
        }

        async getAttentionItem(id: string, scope?: AttentionReadScope): Promise<AttentionItem | undefined> {
                const [item] = await db
                        .select()
                        .from(attentionItems)
                        .where(and(eq(attentionItems.id, id), scope ? attentionReadScope(scope) : undefined));
                return item;
        }

        async getEmployeeDocuments(
                employeeId: string,
        ): Promise<EmployeeDocument[]> {
                return db
                        .select()
                        .from(employeeDocuments)
                        .where(eq(employeeDocuments.employeeId, employeeId))
                        .orderBy(desc(employeeDocuments.uploadedAt));
        }

        async getEmployeeDocument(
                id: string,
        ): Promise<EmployeeDocument | undefined> {
                const [doc] = await db
                        .select()
                        .from(employeeDocuments)
                        .where(eq(employeeDocuments.id, id));
                return doc;
        }

        async getEmployeeDocumentsByType(
                employeeId: string,
                docType: string,
        ): Promise<EmployeeDocument[]> {
                return db
                        .select()
                        .from(employeeDocuments)
                        .where(
                                and(
                                        eq(employeeDocuments.employeeId, employeeId),
                                        eq(employeeDocuments.documentType, docType),
                                ),
                        )
                        .orderBy(desc(employeeDocuments.uploadedAt));
        }

        async createEmployeeDocument(
                doc: InsertEmployeeDocument,
        ): Promise<EmployeeDocument> {
                const [newDoc] = await db
                        .insert(employeeDocuments)
                        .values(doc)
                        .returning();
                return newDoc;
        }

        async deleteEmployeeDocument(id: string): Promise<void> {
                await db.delete(employeeDocuments).where(eq(employeeDocuments.id, id));
        }

        // Policy document methods: each park group's own (S2-17b round 6,
        // migration 0008; server/lib/documentParkGroups.ts).
        async getPolicyDocuments(tenantId: string): Promise<PolicyDocument[]> {
                return db
                        .select()
                        .from(policyDocuments)
                        .where(documentOwnedBy(policyDocuments.tenantId, tenantId, policyDocuments.branchId))
                        .orderBy(desc(policyDocuments.versionInt));
        }

        /** Any park group's policy, by id — for a contract reading the policy it acknowledged. */
        async getPolicyDocument(id: string): Promise<PolicyDocument | undefined> {
                const [policy] = await db
                        .select()
                        .from(policyDocuments)
                        .where(eq(policyDocuments.id, id));
                return policy;
        }

        /** The park group's own policy, or nothing — another park group's is the same as none. */
        async getPolicyDocumentInParkGroup(id: string, tenantId: string): Promise<PolicyDocument | undefined> {
                const [policy] = await db
                        .select()
                        .from(policyDocuments)
                        .where(and(
                                eq(policyDocuments.id, id),
                                documentOwnedBy(policyDocuments.tenantId, tenantId, policyDocuments.branchId),
                        ));
                return policy;
        }

        async getLatestPublishedPolicy(tenantId: string): Promise<PolicyDocument | undefined> {
                const [policy] = await db
                        .select()
                        .from(policyDocuments)
                        .where(and(
                                eq(policyDocuments.status, "published"),
                                documentOwnedBy(policyDocuments.tenantId, tenantId, policyDocuments.branchId),
                        ))
                        .orderBy(desc(policyDocuments.versionInt))
                        .limit(1);
                return policy;
        }

        async createPolicyDocument(
                policy: InsertPolicyDocument,
        ): Promise<PolicyDocument> {
                // Calculate next version number for this title — within the
                // policy's own park group (round 6): a second park group's first
                // "Rules & Regulations" is its version 1.
                const existingPolicies = await db
                        .select()
                        .from(policyDocuments)
                        .where(
                                and(
                                        eq(
                                                policyDocuments.title,
                                                policy.title || "Rules & Regulations",
                                        ),
                                        policy.tenantId
                                                ? documentOwnedBy(policyDocuments.tenantId, policy.tenantId, policyDocuments.branchId)
                                                : undefined,
                                ),
                        )
                        .orderBy(desc(policyDocuments.versionInt))
                        .limit(1);

                const nextVersion =
                        existingPolicies.length > 0
                                ? existingPolicies[0].versionInt + 1
                                : 1;

                // Calculate content hash
                const contentToHash = policy.contentHtml || "";
                const contentHash = await this.hashContent(contentToHash);

                const [newPolicy] = await db
                        .insert(policyDocuments)
                        .values({
                                ...policy,
                                versionInt: nextVersion,
                                contentHash,
                        })
                        .returning();
                return newPolicy;
        }

        async updatePolicyDocument(
                id: string,
                policy: Partial<InsertPolicyDocument>,
        ): Promise<PolicyDocument> {
                // Recalculate content hash if content changed
                let contentHash = undefined;
                if (policy.contentHtml !== undefined) {
                        contentHash = await this.hashContent(policy.contentHtml || "");
                }

                const [updated] = await db
                        .update(policyDocuments)
                        .set({
                                ...policy,
                                ...(contentHash ? { contentHash } : {}),
                                updatedAt: new Date(),
                        })
                        .where(eq(policyDocuments.id, id))
                        .returning();
                return updated;
        }

        async publishPolicyDocument(
                id: string,
                userId: string,
        ): Promise<PolicyDocument> {
                const [published] = await db
                        .update(policyDocuments)
                        .set({
                                status: "published",
                                publishedAt: new Date(),
                                updatedBy: userId,
                                updatedAt: new Date(),
                        })
                        .where(eq(policyDocuments.id, id))
                        .returning();
                return published;
        }

        async archivePolicyDocument(
                id: string,
                userId: string,
        ): Promise<PolicyDocument> {
                const [archived] = await db
                        .update(policyDocuments)
                        .set({
                                status: "archived",
                                updatedBy: userId,
                                updatedAt: new Date(),
                        })
                        .where(eq(policyDocuments.id, id))
                        .returning();
                return archived;
        }

        // Employee offboarding methods
        // SCRUM-794: the profile's current offboarding. One an Onboard Again
        // employment has since followed (re-onboarded) is the record of the
        // contract it ended, kept as history, and is not the profile's
        // offboarding any more.
        async getEmployeeOffboarding(
                employeeId: string,
        ): Promise<EmployeeOffboarding | undefined> {
                const [offboarding] = await db
                        .select()
                        .from(employeeOffboarding)
                        .where(and(eq(employeeOffboarding.employeeId, employeeId), isNull(employeeOffboarding.reonboardedAt)))
                        .orderBy(desc(employeeOffboarding.createdAt))
                        .limit(1);
                return offboarding;
        }

        async getOffboardingById(
                id: string,
        ): Promise<EmployeeOffboarding | undefined> {
                const [offboarding] = await db
                        .select()
                        .from(employeeOffboarding)
                        .where(eq(employeeOffboarding.id, id));
                return offboarding;
        }

        async createEmployeeOffboarding(
                offboarding: InsertEmployeeOffboarding,
        ): Promise<EmployeeOffboarding> {
                const [newOffboarding] = await db
                        .insert(employeeOffboarding)
                        .values(offboarding)
                        .returning();
                return newOffboarding;
        }

        async updateEmployeeOffboarding(
                id: string,
                offboarding: Partial<InsertEmployeeOffboarding>,
                executor: DbExecutor = db,
        ): Promise<EmployeeOffboarding> {
                const [updated] = await executor
                        .update(employeeOffboarding)
                        .set({ ...offboarding, updatedAt: new Date() })
                        .where(eq(employeeOffboarding.id, id))
                        .returning();
                return updated;
        }

        // Offboarding checklist methods
        async getOffboardingChecklist(
                offboardingId: string,
        ): Promise<OffboardingChecklist[]> {
                return db
                        .select()
                        .from(offboardingChecklist)
                        .where(eq(offboardingChecklist.offboardingId, offboardingId))
                        .orderBy(offboardingChecklist.sortOrder);
        }

        async createOffboardingChecklistItem(
                item: InsertOffboardingChecklist,
                executor: DbExecutor = db,
        ): Promise<OffboardingChecklist> {
                const [created] = await executor
                        .insert(offboardingChecklist)
                        .values(item)
                        .returning();
                return created;
        }

        async updateOffboardingChecklistItem(
                id: string,
                updates: Partial<OffboardingChecklist>,
        ): Promise<OffboardingChecklist> {
                const [updated] = await db
                        .update(offboardingChecklist)
                        .set(updates)
                        .where(eq(offboardingChecklist.id, id))
                        .returning();
                return updated;
        }

        async deleteOffboardingChecklistItem(id: string): Promise<void> {
                await db
                        .delete(offboardingChecklist)
                        .where(eq(offboardingChecklist.id, id));
        }

        // Employee letters methods
        async getEmployeeLetters(employeeId: string): Promise<EmployeeLetter[]> {
                return db
                        .select()
                        .from(employeeLetters)
                        .where(eq(employeeLetters.employeeId, employeeId))
                        .orderBy(desc(employeeLetters.createdAt));
        }

        async getEmployeeLetter(id: string): Promise<EmployeeLetter | undefined> {
                const [letter] = await db
                        .select()
                        .from(employeeLetters)
                        .where(eq(employeeLetters.id, id));
                return letter;
        }

        async getEmployeeLetterByToken(
                token: string,
        ): Promise<EmployeeLetter | undefined> {
                const [letter] = await db
                        .select()
                        .from(employeeLetters)
                        .where(eq(employeeLetters.signingToken, token));
                return letter;
        }

        /** The park group's unsigned letters: a letter is its employee's (round 6). */
        async getUnsignedLettersCount(tenantId: string, branchId?: string): Promise<number> {
                const conditions = [
                        eq(employeeLetters.status, "signing_link_created"),
                        eq(employees.tenantId, tenantId),
                ];
                if (branchId) {
                        conditions.push(eq(employeeLetters.branchId, branchId));
                }
                const [result] = await db
                        .select({ count: sql<number>`count(*)::int` })
                        .from(employeeLetters)
                        .innerJoin(employees, eq(employees.id, employeeLetters.employeeId))
                        .where(and(...conditions));
                return result?.count || 0;
        }

        async createEmployeeLetter(
                letter: InsertEmployeeLetter,
        ): Promise<EmployeeLetter> {
                const [newLetter] = await db
                        .insert(employeeLetters)
                        .values(letter)
                        .returning();
                return newLetter;
        }

        async updateEmployeeLetter(
                id: string,
                letter: Partial<EmployeeLetter>,
        ): Promise<EmployeeLetter> {
                const [updated] = await db
                        .update(employeeLetters)
                        .set({ ...letter, updatedAt: new Date() })
                        .where(eq(employeeLetters.id, id))
                        .returning();
                return updated;
        }

        // Asset catalog methods: each park group's own (S2-17b round 6,
        // migration 0008; server/lib/documentParkGroups.ts).
        async getAssetCatalog(tenantId: string): Promise<AssetCatalog[]> {
                return db
                        .select()
                        .from(assetCatalog)
                        .where(and(eq(assetCatalog.isActive, true), documentOwnedBy(assetCatalog.tenantId, tenantId)))
                        .orderBy(assetCatalog.name);
        }

        async getAssetCatalogItem(id: string): Promise<AssetCatalog | undefined> {
                const [item] = await db
                        .select()
                        .from(assetCatalog)
                        .where(eq(assetCatalog.id, id));
                return item;
        }

        /** The park group's own catalogue item, or nothing — another park group's is the same as none. */
        async getAssetCatalogItemInParkGroup(id: string, tenantId: string): Promise<AssetCatalog | undefined> {
                const [item] = await db
                        .select()
                        .from(assetCatalog)
                        .where(and(eq(assetCatalog.id, id), documentOwnedBy(assetCatalog.tenantId, tenantId)));
                return item;
        }

        async createAssetCatalogItem(
                item: InsertAssetCatalog,
        ): Promise<AssetCatalog> {
                const [newItem] = await db
                        .insert(assetCatalog)
                        .values(item)
                        .returning();
                return newItem;
        }

        async updateAssetCatalogItem(
                id: string,
                item: Partial<InsertAssetCatalog>,
        ): Promise<AssetCatalog> {
                const [updated] = await db
                        .update(assetCatalog)
                        .set(item)
                        .where(eq(assetCatalog.id, id))
                        .returning();
                return updated;
        }

        async deleteAssetCatalogItem(id: string): Promise<void> {
                await db
                        .update(assetCatalog)
                        .set({ isActive: false })
                        .where(eq(assetCatalog.id, id));
        }

        // Employee assets methods
        async getEmployeeAssets(employeeId: string): Promise<EmployeeAsset[]> {
                return db
                        .select()
                        .from(employeeAssets)
                        .where(eq(employeeAssets.employeeId, employeeId))
                        .orderBy(desc(employeeAssets.assignedAt));
        }

        async getEmployeeAsset(id: string): Promise<EmployeeAsset | undefined> {
                const [asset] = await db
                        .select()
                        .from(employeeAssets)
                        .where(eq(employeeAssets.id, id));
                return asset;
        }

        async createEmployeeAsset(
                asset: InsertEmployeeAsset,
        ): Promise<EmployeeAsset> {
                const [newAsset] = await db
                        .insert(employeeAssets)
                        .values(asset)
                        .returning();
                return newAsset;
        }

        async updateEmployeeAsset(
                id: string,
                asset: Partial<EmployeeAsset>,
        ): Promise<EmployeeAsset> {
                const [updated] = await db
                        .update(employeeAssets)
                        .set({ ...asset, updatedAt: new Date() })
                        .where(eq(employeeAssets.id, id))
                        .returning();
                return updated;
        }

        async returnEmployeeAsset(
                id: string,
                returnedBy: string,
                returnNotes?: string,
        ): Promise<EmployeeAsset> {
                const [updated] = await db
                        .update(employeeAssets)
                        .set({
                                returnedAt: new Date(),
                                returnedBy,
                                returnNotes,
                                updatedAt: new Date(),
                        })
                        .where(eq(employeeAssets.id, id))
                        .returning();
                return updated;
        }

        async getUnreturnedAssetsForEmployee(
                employeeId: string,
        ): Promise<EmployeeAsset[]> {
                return db
                        .select()
                        .from(employeeAssets)
                        .where(
                                and(
                                        eq(employeeAssets.employeeId, employeeId),
                                        eq(employeeAssets.returnRequired, true),
                                        sql`${employeeAssets.returnedAt} IS NULL`,
                                ),
                        )
                        .orderBy(employeeAssets.assetNameSnapshot);
        }

        async getUnreturnedAssetsCount(branchId?: string): Promise<number> {
                const conditions = [
                        eq(employeeAssets.returnRequired, true),
                        sql`${employeeAssets.returnedAt} IS NULL`,
                ];
                if (branchId) {
                        conditions.push(eq(employeeAssets.branchId, branchId));
                }
                const [result] = await db
                        .select({ count: sql<number>`count(*)::int` })
                        .from(employeeAssets)
                        .where(and(...conditions));
                return result?.count || 0;
        }

        async updateAssetsExpectedReturnBy(
                employeeId: string,
                expectedReturnBy: Date,
                executor: DbExecutor = db,
        ): Promise<void> {
                await executor
                        .update(employeeAssets)
                        .set({ expectedReturnBy, updatedAt: new Date() })
                        .where(
                                and(
                                        eq(employeeAssets.employeeId, employeeId),
                                        eq(employeeAssets.returnRequired, true),
                                        sql`${employeeAssets.returnedAt} IS NULL`,
                                ),
                        );
        }

        // Employment state methods
        async getEmployeesInLeavingState(): Promise<Employee[]> {
                return db
                        .select()
                        .from(employees)
                        .where(eq(employees.employmentState, "LEAVING"));
        }

        async updateEmployeeState(
                id: string,
                state: "ACTIVE" | "LEAVING" | "LEFT",
        ): Promise<Employee> {
                const [updated] = await db
                        .update(employees)
                        .set({ employmentState: state })
                        .where(eq(employees.id, id))
                        .returning();
                return updated;
        }

        // ==========================================
        // TIMEKEEPING / KIOSK SYSTEM
        // ==========================================

        // Kiosk devices
        async getKioskDevices(branchId?: string): Promise<KioskDevice[]> {
                if (branchId) {
                        return db
                                .select()
                                .from(kioskDevices)
                                .where(eq(kioskDevices.branchId, branchId))
                                .orderBy(kioskDevices.name);
                }
                return db.select().from(kioskDevices).orderBy(kioskDevices.name);
        }

        async getKioskDevice(id: string): Promise<KioskDevice | undefined> {
                const [device] = await db
                        .select()
                        .from(kioskDevices)
                        .where(eq(kioskDevices.id, id));
                return device;
        }

        async getKioskDeviceBySecret(
                secretHash: string,
        ): Promise<KioskDevice | undefined> {
                const [device] = await db
                        .select()
                        .from(kioskDevices)
                        .where(eq(kioskDevices.deviceSecretHash, secretHash));
                return device;
        }

        async createKioskDevice(device: InsertKioskDevice): Promise<KioskDevice> {
                const [created] = await db
                        .insert(kioskDevices)
                        .values(device)
                        .returning();
                return created;
        }

        async updateKioskDevice(
                id: string,
                device: Partial<InsertKioskDevice>,
        ): Promise<KioskDevice> {
                const [updated] = await db
                        .update(kioskDevices)
                        .set({ ...device, updatedAt: new Date() })
                        .where(eq(kioskDevices.id, id))
                        .returning();
                return updated;
        }

        async updateKioskDeviceLastSeen(id: string): Promise<void> {
                await db
                        .update(kioskDevices)
                        .set({ lastSeenAt: new Date() })
                        .where(eq(kioskDevices.id, id));
        }

        async deleteKioskDevice(id: string): Promise<void> {
                await db.delete(kioskDevices).where(eq(kioskDevices.id, id));
        }

        // Enrollment sessions
        async getEnrollmentSession(
                id: string,
        ): Promise<EnrollmentSession | undefined> {
                const [session] = await db
                        .select()
                        .from(enrollmentSessions)
                        .where(eq(enrollmentSessions.id, id));
                return session;
        }

        async getEnrollmentSessionByToken(
                tokenHash: string,
        ): Promise<EnrollmentSession | undefined> {
                const [session] = await db
                        .select()
                        .from(enrollmentSessions)
                        .where(eq(enrollmentSessions.tokenHash, tokenHash));
                return session;
        }

        async getEnrollmentSessionsForEmployee(
                employeeId: string,
        ): Promise<EnrollmentSession[]> {
                return db
                        .select()
                        .from(enrollmentSessions)
                        .where(eq(enrollmentSessions.employeeId, employeeId))
                        .orderBy(desc(enrollmentSessions.createdAt));
        }

        async createEnrollmentSession(
                session: InsertEnrollmentSession,
        ): Promise<EnrollmentSession> {
                const [created] = await db
                        .insert(enrollmentSessions)
                        .values(session)
                        .returning();
                return created;
        }

        async markEnrollmentSessionUsed(id: string): Promise<EnrollmentSession> {
                const [updated] = await db
                        .update(enrollmentSessions)
                        .set({ usedAt: new Date() })
                        .where(eq(enrollmentSessions.id, id))
                        .returning();
                return updated;
        }

        // Time events
        async getTimeEvents(options?: {
                branchId?: string;
                branchIds?: string[];
                employeeId?: string;
                dateFrom?: Date;
                dateTo?: Date;
                authMethod?: string;
                eventType?: string;
                limit?: number;
                offset?: number;
        }): Promise<TimeEvent[]> {
                const conditions = [];
                if (options?.branchId) {
                        conditions.push(eq(timeEvents.branchId, options.branchId));
                }
                if (options?.branchIds && options.branchIds.length > 0) {
                        conditions.push(inArray(timeEvents.branchId, options.branchIds));
                }
                if (options?.employeeId) {
                        conditions.push(eq(timeEvents.employeeId, options.employeeId));
                }
                if (options?.dateFrom) {
                        conditions.push(gte(timeEvents.eventTime, options.dateFrom));
                }
                if (options?.dateTo) {
                        conditions.push(lte(timeEvents.eventTime, options.dateTo));
                }
                if (options?.authMethod) {
                        conditions.push(
                                eq(timeEvents.authMethod, options.authMethod as any),
                        );
                }
                if (options?.eventType) {
                        conditions.push(eq(timeEvents.eventType, options.eventType as any));
                }

                let query = db.select().from(timeEvents);
                if (conditions.length > 0) {
                        query = query.where(and(...conditions)) as any;
                }
                query = query.orderBy(desc(timeEvents.eventTime)) as any;
                if (options?.limit) {
                        query = query.limit(options.limit) as any;
                }
                if (options?.offset) {
                        query = query.offset(options.offset) as any;
                }
                return query;
        }

        async getTimeEventsCount(options?: {
                branchId?: string;
                branchIds?: string[];
                employeeId?: string;
                dateFrom?: Date;
                dateTo?: Date;
                authMethod?: string;
                eventType?: string;
        }): Promise<number> {
                const conditions = [];
                if (options?.branchId) {
                        conditions.push(eq(timeEvents.branchId, options.branchId));
                }
                if (options?.branchIds && options.branchIds.length > 0) {
                        conditions.push(inArray(timeEvents.branchId, options.branchIds));
                }
                if (options?.employeeId) {
                        conditions.push(eq(timeEvents.employeeId, options.employeeId));
                }
                if (options?.dateFrom) {
                        conditions.push(gte(timeEvents.eventTime, options.dateFrom));
                }
                if (options?.dateTo) {
                        conditions.push(lte(timeEvents.eventTime, options.dateTo));
                }
                if (options?.authMethod) {
                        conditions.push(
                                eq(timeEvents.authMethod, options.authMethod as any),
                        );
                }
                if (options?.eventType) {
                        conditions.push(eq(timeEvents.eventType, options.eventType as any));
                }

                let query = db
                        .select({ count: sql<number>`count(*)::int` })
                        .from(timeEvents);
                if (conditions.length > 0) {
                        query = query.where(and(...conditions)) as any;
                }
                const [result] = await query;
                return result?.count || 0;
        }

        async getLastTimeEvent(employeeId: string): Promise<TimeEvent | undefined> {
                const [event] = await db
                        .select()
                        .from(timeEvents)
                        .where(eq(timeEvents.employeeId, employeeId))
                        .orderBy(desc(timeEvents.eventTime))
                        .limit(1);
                return event;
        }

        async getTimeEvent(id: string): Promise<TimeEvent | undefined> {
                const [event] = await db
                        .select()
                        .from(timeEvents)
                        .where(eq(timeEvents.id, id));
                return event;
        }

        async createTimeEvent(event: InsertTimeEvent, database: Pick<typeof db, "insert" | "select"> = db): Promise<TimeEvent> {
                const [created] = await database.insert(timeEvents).values(event).returning();

                // Automatically update employee presence
                if (created.eventType === "IN" && created.tenantId) {
                        await this.updatePresenceOnClockIn(
                                created.employeeId,
                                created.branchId,
                                created.eventTime,
                                created.tenantId,
                                database,
                        );
                } else if (created.eventType === "OUT" && created.tenantId) {
                        await this.updatePresenceOnClockOut(
                                created.employeeId,
                                created.eventTime,
                                created.tenantId,
                                database,
                        );
                }

                attendanceChanged(created.tenantId);
                return created;
        }

        async updateTimeEvent(
                id: string,
                event: Partial<InsertTimeEvent>,
        ): Promise<TimeEvent> {
                const [updated] = await db
                        .update(timeEvents)
                        .set(event)
                        .where(eq(timeEvents.id, id))
                        .returning();
                return updated;
        }

        async deleteTimeEvent(id: string): Promise<void> {
                await db.delete(timeEvents).where(eq(timeEvents.id, id));
        }

        async getEmployeePinUsageCount(
                employeeId: string,
                days: number,
        ): Promise<number> {
                const fromDate = new Date();
                fromDate.setDate(fromDate.getDate() - days);
                const [result] = await db
                        .select({ count: sql<number>`count(*)::int` })
                        .from(timeEvents)
                        .where(
                                and(
                                        eq(timeEvents.employeeId, employeeId),
                                        eq(timeEvents.authMethod, "PIN"),
                                        gte(timeEvents.eventTime, fromDate),
                                ),
                        );
                return result?.count || 0;
        }

        // Kiosk auth attempts
        async createKioskAuthAttempt(
                attempt: InsertKioskAuthAttempt,
        ): Promise<KioskAuthAttempt> {
                const [created] = await db
                        .insert(kioskAuthAttempts)
                        .values(attempt)
                        .returning();
                return created;
        }

        async getKioskAuthAttempts(options?: {
                branchId?: string;
                employeeId?: string;
                sessionId?: string;
                limit?: number;
        }): Promise<KioskAuthAttempt[]> {
                const conditions = [];
                if (options?.branchId) {
                        conditions.push(eq(kioskAuthAttempts.branchId, options.branchId));
                }
                if (options?.employeeId) {
                        conditions.push(
                                eq(kioskAuthAttempts.employeeId, options.employeeId),
                        );
                }
                if (options?.sessionId) {
                        conditions.push(eq(kioskAuthAttempts.sessionId, options.sessionId));
                }

                let query = db.select().from(kioskAuthAttempts);
                if (conditions.length > 0) {
                        query = query.where(and(...conditions)) as any;
                }
                query = query.orderBy(desc(kioskAuthAttempts.attemptTime)) as any;
                if (options?.limit) {
                        query = query.limit(options.limit) as any;
                }
                return query;
        }

        // Time entries (paired clock in/out)
        async getTimeEntries(options?: {
                branchId?: string;
                branchIds?: string[];
                employeeId?: string;
                dateFrom?: string;
                dateTo?: string;
                status?: string;
                limit?: number;
                offset?: number;
        }): Promise<TimeEntry[]> {
                const conditions = [];
                if (options?.branchId) {
                        conditions.push(eq(timeEntries.branchId, options.branchId));
                }
                if (options?.branchIds && options.branchIds.length > 0) {
                        conditions.push(inArray(timeEntries.branchId, options.branchIds));
                }
                if (options?.employeeId) {
                        conditions.push(eq(timeEntries.employeeId, options.employeeId));
                }
                if (options?.dateFrom) {
                        conditions.push(gte(timeEntries.shiftDate, options.dateFrom));
                }
                if (options?.dateTo) {
                        conditions.push(lte(timeEntries.shiftDate, options.dateTo));
                }
                if (options?.status) {
                        conditions.push(eq(timeEntries.status, options.status as any));
                }

                let query = db.select().from(timeEntries);
                if (conditions.length > 0) {
                        query = query.where(and(...conditions)) as any;
                }
                query = query.orderBy(desc(timeEntries.shiftDate)) as any;
                if (options?.limit) {
                        query = query.limit(options.limit) as any;
                }
                if (options?.offset) {
                        query = query.offset(options.offset) as any;
                }
                return query;
        }

        async getTimeEntry(id: string): Promise<TimeEntry | undefined> {
                const [entry] = await db
                        .select()
                        .from(timeEntries)
                        .where(eq(timeEntries.id, id));
                return entry;
        }

        async getOpenTimeEntry(
                employeeId: string,
                shiftDate: string,
        ): Promise<TimeEntry | undefined> {
                const [entry] = await db
                        .select()
                        .from(timeEntries)
                        .where(
                                and(
                                        eq(timeEntries.employeeId, employeeId),
                                        eq(timeEntries.shiftDate, shiftDate),
                                        isNull(timeEntries.clockOutAt),
                                ),
                        )
                        .orderBy(desc(timeEntries.clockInAt))
                        .limit(1);
                return entry;
        }

        async createTimeEntry(entry: InsertTimeEntry): Promise<TimeEntry> {
                const [created] = await db
                        .insert(timeEntries)
                        .values(entry)
                        .returning();
                return created;
        }

        async updateTimeEntry(
                id: string,
                entry: Partial<InsertTimeEntry>,
        ): Promise<TimeEntry> {
                const updateData = { ...entry, updatedAt: new Date() };
                const [updated] = await db
                        .update(timeEntries)
                        .set(updateData)
                        .where(eq(timeEntries.id, id))
                        .returning();
                return updated;
        }

        async deleteTimeEntry(id: string): Promise<void> {
                await db.delete(timeEntries).where(eq(timeEntries.id, id));
        }

        // Timekeeping issues
        async getTimekeepingIssues(options?: {
                branchId?: string;
                branchIds?: string[];
                employeeId?: string;
                dateFrom?: string;
                dateTo?: string;
                status?: string;
                issueType?: string;
                limit?: number;
                offset?: number;
        }): Promise<TimekeepingIssue[]> {
                const conditions = [];
                if (options?.branchId) {
                        conditions.push(eq(timekeepingIssues.branchId, options.branchId));
                }
                if (options?.branchIds && options.branchIds.length > 0) {
                        conditions.push(
                                inArray(timekeepingIssues.branchId, options.branchIds),
                        );
                }
                if (options?.employeeId) {
                        conditions.push(
                                eq(timekeepingIssues.employeeId, options.employeeId),
                        );
                }
                if (options?.dateFrom) {
                        conditions.push(gte(timekeepingIssues.issueDate, options.dateFrom));
                }
                if (options?.dateTo) {
                        conditions.push(lte(timekeepingIssues.issueDate, options.dateTo));
                }
                if (options?.status) {
                        conditions.push(
                                eq(timekeepingIssues.status, options.status as any),
                        );
                }
                if (options?.issueType) {
                        conditions.push(
                                eq(timekeepingIssues.issueType, options.issueType as any),
                        );
                }

                let query = db.select().from(timekeepingIssues);
                if (conditions.length > 0) {
                        query = query.where(and(...conditions)) as any;
                }
                query = query.orderBy(desc(timekeepingIssues.issueDate)) as any;
                if (options?.limit) {
                        query = query.limit(options.limit) as any;
                }
                if (options?.offset) {
                        query = query.offset(options.offset) as any;
                }
                return query;
        }

        async getTimekeepingIssuesCount(options?: {
                branchId?: string;
                branchIds?: string[];
                status?: string;
                dateFrom?: string;
                dateTo?: string;
        }): Promise<number> {
                const conditions = [];
                if (options?.branchId) {
                        conditions.push(eq(timekeepingIssues.branchId, options.branchId));
                }
                if (options?.branchIds && options.branchIds.length > 0) {
                        conditions.push(
                                inArray(timekeepingIssues.branchId, options.branchIds),
                        );
                }
                if (options?.status) {
                        conditions.push(
                                eq(timekeepingIssues.status, options.status as any),
                        );
                }
                if (options?.dateFrom) {
                        conditions.push(gte(timekeepingIssues.issueDate, options.dateFrom));
                }
                if (options?.dateTo) {
                        conditions.push(lte(timekeepingIssues.issueDate, options.dateTo));
                }

                let query = db
                        .select({ count: sql<number>`count(*)::int` })
                        .from(timekeepingIssues);
                if (conditions.length > 0) {
                        query = query.where(and(...conditions)) as any;
                }
                const [result] = await query;
                return result?.count || 0;
        }

        async getTimekeepingIssue(
                id: string,
        ): Promise<TimekeepingIssue | undefined> {
                const [issue] = await db
                        .select()
                        .from(timekeepingIssues)
                        .where(eq(timekeepingIssues.id, id));
                return issue;
        }

        async createTimekeepingIssue(
                issue: InsertTimekeepingIssue,
        ): Promise<TimekeepingIssue> {
                const [created] = await db
                        .insert(timekeepingIssues)
                        .values(issue)
                        .returning();
                return created;
        }

        async updateTimekeepingIssue(
                id: string,
                issue: Partial<InsertTimekeepingIssue>,
        ): Promise<TimekeepingIssue> {
                const updateData = { ...issue, updatedAt: new Date() };
                const [updated] = await db
                        .update(timekeepingIssues)
                        .set(updateData)
                        .where(eq(timekeepingIssues.id, id))
                        .returning();
                return updated;
        }

        async resolveTimekeepingIssue(
                id: string,
                resolvedBy: string,
                resolutionNote?: string,
        ): Promise<TimekeepingIssue> {
                const [updated] = await db
                        .update(timekeepingIssues)
                        .set({
                                status: "RESOLVED",
                                resolvedBy,
                                resolvedAt: new Date(),
                                resolutionNote,
                                updatedAt: new Date(),
                        })
                        .where(eq(timekeepingIssues.id, id))
                        .returning();
                return updated;
        }

        // Employee schedule helpers
        async getEmployeeScheduledShift(
                employeeId: string,
                date: string,
                preferredBranchId?: string,
        ): Promise<
                | {
                                assignmentId: string;
                                branchId: string;
                                branchName: string;
                                startTime: string;
                                endTime: string;
                                shiftDate: string;
                  }
                | undefined
        > {
                // Get all assignments for this employee on this date
                const assignments = await db
                        .select({
                                assignmentId: scheduleAssignments.id,
                                branchId: scheduleShiftRows.branchId,
                                branchName: branches.name,
                                startTime: scheduleShiftRows.startTime,
                                endTime: scheduleShiftRows.endTime,
                                shiftDate: scheduleAssignments.shiftDate,
                        })
                        .from(scheduleAssignments)
                        .innerJoin(
                                scheduleShiftRows,
                                eq(scheduleAssignments.shiftRowId, scheduleShiftRows.id),
                        )
                        .innerJoin(branches, eq(scheduleShiftRows.branchId, branches.id))
                        .where(
                                and(
                                        eq(scheduleAssignments.employeeId, employeeId),
                                        eq(scheduleAssignments.shiftDate, date),
                                ),
                        );

                if (assignments.length === 0) {
                        return undefined;
                }

                // Prefer the assignment for the kiosk branch if specified
                if (preferredBranchId) {
                        const preferredAssignment = assignments.find(
                                (a) => a.branchId === preferredBranchId,
                        );
                        if (preferredAssignment) {
                                return preferredAssignment;
                        }
                }

                // Otherwise return the first assignment
                return assignments[0];
        }

        async getEmployeeAnyScheduledShift(
                employeeId: string,
                date: string,
        ): Promise<boolean> {
                // Check if employee has ANY shift at ANY branch on this date
                const assignments = await db
                        .select({ id: scheduleAssignments.id })
                        .from(scheduleAssignments)
                        .where(
                                and(
                                        eq(scheduleAssignments.employeeId, employeeId),
                                        eq(scheduleAssignments.shiftDate, date),
                                ),
                        )
                        .limit(1);

                return assignments.length > 0;
        }

        // Employee face enrollment
        async updateEmployeeFaceEnrollment(
                id: string,
                faceId: string,
                status: "ENROLLED" | "SUSPENDED",
        ): Promise<Employee> {
                const [updated] = await db
                        .update(employees)
                        .set({
                                faceId,
                                faceEnrollmentStatus: status,
                                faceEnrolledAt: status === "ENROLLED" ? new Date() : null,
                        })
                        .where(eq(employees.id, id))
                        .returning();
                return updated;
        }

        async updateEmployeePin(id: string, pinHash: string): Promise<Employee> {
                const [updated] = await db
                        .update(employees)
                        .set({
                                timeclockPinHash: pinHash,
                                timeclockPinSetAt: new Date(),
                        })
                        .where(eq(employees.id, id))
                        .returning();
                return updated;
        }

        async getEmployeeByPhoneE164(
                phoneE164: string,
        ): Promise<Employee | undefined> {
                const [employee] = await db
                        .select()
                        .from(employees)
                        .where(eq(employees.phoneE164, phoneE164));
                return employee;
        }

        async getEmployeeByPhoneE164InTenant(
                phoneE164: string,
                tenantId: string,
        ): Promise<Employee | undefined> {
                const [employee] = await db
                        .select()
                        .from(employees)
                        .where(
                                and(
                                        eq(employees.phoneE164, phoneE164),
                                        eq(employees.tenantId, tenantId),
                                ),
                        );
                return employee;
        }

        async updateEmployeePhoneE164(
                id: string,
                phoneE164: string,
        ): Promise<Employee> {
                const [updated] = await db
                        .update(employees)
                        .set({ phoneE164, updatedAt: new Date() })
                        .where(eq(employees.id, id))
                        .returning();
                return updated;
        }

        async incrementEmployeePhoneFallbackUsage(id: string): Promise<void> {
                const employee = await this.getEmployee(id);
                if (!employee) return;

                const resetAt = employee.phoneFallbackCountResetAt
                        ? new Date(employee.phoneFallbackCountResetAt)
                        : null;
                const thirtyDaysAgo = new Date();
                thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

                if (!resetAt || resetAt < thirtyDaysAgo) {
                        await db
                                .update(employees)
                                .set({
                                        phoneFallbackCount30Day: 1,
                                        phoneFallbackCountResetAt: new Date(),
                                })
                                .where(eq(employees.id, id));
                } else {
                        await db
                                .update(employees)
                                .set({
                                        phoneFallbackCount30Day: sql`COALESCE(${employees.phoneFallbackCount30Day}, 0) + 1`,
                                })
                                .where(eq(employees.id, id));
                }
        }

        async getEmployeePhoneFallbackCount(
                employeeId: string,
                days: number,
        ): Promise<number> {
                const fromDate = new Date();
                fromDate.setDate(fromDate.getDate() - days);
                const [result] = await db
                        .select({ count: sql<number>`count(*)::int` })
                        .from(timeEvents)
                        .where(
                                and(
                                        eq(timeEvents.employeeId, employeeId),
                                        eq(timeEvents.authMethod, "PHONE_FALLBACK"),
                                        gte(timeEvents.eventTime, fromDate),
                                ),
                        );
                return result?.count || 0;
        }

        async incrementEmployeePinUsage(id: string): Promise<void> {
                const employee = await this.getEmployee(id);
                if (!employee) return;

                const resetAt = employee.pinUsageCountResetAt
                        ? new Date(employee.pinUsageCountResetAt)
                        : null;
                const thirtyDaysAgo = new Date();
                thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

                if (!resetAt || resetAt < thirtyDaysAgo) {
                        await db
                                .update(employees)
                                .set({
                                        pinUsageCount30Day: 1,
                                        pinUsageCountResetAt: new Date(),
                                })
                                .where(eq(employees.id, id));
                } else {
                        await db
                                .update(employees)
                                .set({
                                        pinUsageCount30Day: sql`COALESCE(${employees.pinUsageCount30Day}, 0) + 1`,
                                })
                                .where(eq(employees.id, id));
                }
        }

        async refreshEmployeePinUsageCount(id: string): Promise<number> {
                const count = await this.getEmployeePinUsageCount(id, 30);
                await db
                        .update(employees)
                        .set({
                                pinUsageCount30Day: count,
                                pinUsageCountResetAt: new Date(),
                        })
                        .where(eq(employees.id, id));
                return count;
        }

        private async hashContent(content: string): Promise<string> {
                const crypto = await import("crypto");
                return crypto.createHash("sha256").update(content).digest("hex");
        }

        async getEnrolledEmployees(branchId?: string): Promise<Employee[]> {
                const conditions = [eq(employees.faceEnrollmentStatus, "ENROLLED")];
                if (branchId) {
                        conditions.push(eq(employees.branchId, branchId));
                }
                return await db
                        .select()
                        .from(employees)
                        .where(and(...conditions));
        }

        async getEnrolledEmployeesInTenant(
                tenantId: string,
                branchId?: string,
        ): Promise<Employee[]> {
                const conditions = [
                        eq(employees.faceEnrollmentStatus, "ENROLLED"),
                        eq(employees.tenantId, tenantId),
                ];
                if (branchId) {
                        conditions.push(eq(employees.branchId, branchId));
                }
                return await db
                        .select()
                        .from(employees)
                        .where(and(...conditions));
        }

        // ============================================
        // DEPARTMENTS (company-wide, assigned to branches)
        // ============================================

        async getDepartments(branchId?: string): Promise<Department[]> {
                if (branchId) {
                        const assigned = await db
                                .select({
                                        departmentId: departmentBranchAssignments.departmentId,
                                })
                                .from(departmentBranchAssignments)
                                .where(eq(departmentBranchAssignments.branchId, branchId));
                        const departmentIds = assigned.map((a) => a.departmentId);
                        if (departmentIds.length === 0) return [];
                        return await db
                                .select()
                                .from(departments)
                                .where(inArray(departments.id, departmentIds))
                                .orderBy(departments.displayOrder, departments.name);
                }
                return await db
                        .select()
                        .from(departments)
                        .orderBy(departments.displayOrder, departments.name);
        }

        async getDepartmentsWithBranches(): Promise<DepartmentWithBranches[]> {
                const allDepts = await db
                        .select()
                        .from(departments)
                        .orderBy(departments.displayOrder, departments.name);
                const allAssignments = await db
                        .select()
                        .from(departmentBranchAssignments)
                        .innerJoin(
                                branches,
                                eq(departmentBranchAssignments.branchId, branches.id),
                        );

                return allDepts.map((dept) => {
                        const deptBranches = allAssignments
                                .filter(
                                        (a) =>
                                                a.department_branch_assignments.departmentId ===
                                                dept.id,
                                )
                                .map((a) => a.branches);
                        const employeeCount = 0;
                        return { ...dept, branches: deptBranches, employeeCount };
                });
        }

        async getDepartment(id: string): Promise<Department | undefined> {
                const [dept] = await db
                        .select()
                        .from(departments)
                        .where(eq(departments.id, id));
                return dept || undefined;
        }

        async getDepartmentWithBranches(
                id: string,
        ): Promise<DepartmentWithBranches | undefined> {
                const dept = await this.getDepartment(id);
                if (!dept) return undefined;

                const assignments = await db
                        .select()
                        .from(departmentBranchAssignments)
                        .innerJoin(
                                branches,
                                eq(departmentBranchAssignments.branchId, branches.id),
                        )
                        .where(eq(departmentBranchAssignments.departmentId, id));

                const deptBranches = assignments.map((a) => a.branches);
                const employeeCount = await this.getEmployeeCountByDepartment(id);
                return { ...dept, branches: deptBranches, employeeCount };
        }

        async createDepartment(
                department: InsertDepartment,
                branchIds?: string[],
                assignedBy?: string,
        ): Promise<Department> {
                const [dept] = await db
                        .insert(departments)
                        .values(department)
                        .returning();
                if (branchIds && branchIds.length > 0) {
                        await this.setDepartmentBranchAssignments(
                                dept.id,
                                branchIds,
                                assignedBy,
                        );
                }
                return dept;
        }

        async updateDepartment(
                id: string,
                updates: Partial<InsertDepartment>,
        ): Promise<Department> {
                const [dept] = await db
                        .update(departments)
                        .set({ ...updates, updatedAt: new Date() })
                        .where(eq(departments.id, id))
                        .returning();
                return dept;
        }

        async deactivateDepartment(id: string): Promise<Department> {
                const [dept] = await db
                        .update(departments)
                        .set({ isActive: false, updatedAt: new Date() })
                        .where(eq(departments.id, id))
                        .returning();
                return dept;
        }

        async reorderDepartments(orderedIds: string[]): Promise<void> {
                for (let i = 0; i < orderedIds.length; i++) {
                        await db
                                .update(departments)
                                .set({ displayOrder: i, updatedAt: new Date() })
                                .where(eq(departments.id, orderedIds[i]));
                }
        }

        async getEmployeeCountByDepartment(departmentId: string): Promise<number> {
                const result = await db
                        .select({ count: sql<number>`count(*)::int` })
                        .from(employees)
                        .where(eq(employees.primaryDepartmentId, departmentId));
                return result[0]?.count || 0;
        }

        async getDepartmentBranchAssignments(
                departmentId: string,
        ): Promise<DepartmentBranchAssignment[]> {
                return await db
                        .select()
                        .from(departmentBranchAssignments)
                        .where(eq(departmentBranchAssignments.departmentId, departmentId));
        }

        async setDepartmentBranchAssignments(
                departmentId: string,
                branchIds: string[],
                assignedBy?: string,
        ): Promise<void> {
                await db
                        .delete(departmentBranchAssignments)
                        .where(eq(departmentBranchAssignments.departmentId, departmentId));

                if (branchIds.length > 0) {
                        const values = branchIds.map((branchId) => ({
                                departmentId,
                                branchId,
                                assignedBy: assignedBy || null,
                        }));
                        await db.insert(departmentBranchAssignments).values(values);
                }
        }

        // ============================================
        // ROLES (company-wide)
        // ============================================

        async getRoles(): Promise<Role[]> {
                return await db.select().from(roles).orderBy(roles.name);
        }

        async getRole(id: string): Promise<Role | undefined> {
                const [role] = await db.select().from(roles).where(eq(roles.id, id));
                return role || undefined;
        }

        async createRole(role: InsertRole): Promise<Role> {
                const [newRole] = await db.insert(roles).values(role).returning();
                return newRole;
        }

        async updateRole(id: string, updates: Partial<InsertRole>): Promise<Role> {
                const [role] = await db
                        .update(roles)
                        .set({ ...updates, updatedAt: new Date() })
                        .where(eq(roles.id, id))
                        .returning();
                return role;
        }

        async deactivateRole(id: string): Promise<Role> {
                const [role] = await db
                        .update(roles)
                        .set({ isActive: false, updatedAt: new Date() })
                        .where(eq(roles.id, id))
                        .returning();
                return role;
        }

        async getEmployeeCountByRole(roleId: string): Promise<number> {
                const result = await db
                        .select({ count: sql<number>`count(*)::int` })
                        .from(employeeRoles)
                        .where(eq(employeeRoles.roleId, roleId));
                return result[0]?.count || 0;
        }

        async getEmployeesByRole(
                roleId: string,
                tenantId: string,
        ): Promise<{ employeeId: string; roleId: string }[]> {
                const results = await db
                        .select({
                                employeeId: employeeRoles.employeeId,
                                roleId: employeeRoles.roleId,
                        })
                        .from(employeeRoles)
                        .innerJoin(employees, eq(employees.id, employeeRoles.employeeId))
                        .where(and(eq(employeeRoles.roleId, roleId), eq(employees.tenantId, tenantId)));
                return results;
        }

        async setRoleEmployees(
                roleId: string,
                employeeIds: string[],
                tenantId: string,
        ): Promise<void> {
                // Delete existing role-employee mappings for this role — the
                // park group's own only; another park group's holders stand.
                await db.delete(employeeRoles).where(and(
                        eq(employeeRoles.roleId, roleId),
                        inArray(
                                employeeRoles.employeeId,
                                db.select({ id: employees.id }).from(employees).where(eq(employees.tenantId, tenantId)),
                        ),
                ));

                // Insert new mappings
                if (employeeIds.length > 0) {
                        await db.insert(employeeRoles).values(
                                employeeIds.map((employeeId) => ({
                                        employeeId,
                                        roleId,
                                        isPrimary: false,
                                })),
                        );
                }
        }

        async getRoleWithBranches(
                roleId: string,
        ): Promise<RoleWithBranches | undefined> {
                const role = await this.getRole(roleId);
                if (!role) return undefined;

                const branchAssignments = await db
                        .select({
                                branch: branches,
                        })
                        .from(roleBranchAssignments)
                        .innerJoin(
                                branches,
                                eq(roleBranchAssignments.branchId, branches.id),
                        )
                        .where(eq(roleBranchAssignments.roleId, roleId));

                const employeeCount = await this.getEmployeeCountByRole(roleId);

                return {
                        ...role,
                        branches: branchAssignments.map((ba) => ba.branch),
                        employeeCount,
                };
        }

        async setRoleBranchAssignments(
                roleId: string,
                branchIds: string[],
                assignedBy?: string,
        ): Promise<void> {
                // Delete existing assignments
                await db
                        .delete(roleBranchAssignments)
                        .where(eq(roleBranchAssignments.roleId, roleId));

                // Insert new assignments
                if (branchIds.length > 0) {
                        await db.insert(roleBranchAssignments).values(
                                branchIds.map((branchId) => ({
                                        roleId,
                                        branchId,
                                        assignedBy,
                                })),
                        );
                }
        }

        // ============================================
        // ROLE-DEPARTMENT MAPPING
        // ============================================

        async getRoleDepartmentMappings(
                roleId?: string,
                departmentId?: string,
        ): Promise<RoleDepartmentMap[]> {
                const conditions = [];
                if (roleId) conditions.push(eq(roleDepartmentMap.roleId, roleId));
                if (departmentId)
                        conditions.push(eq(roleDepartmentMap.departmentId, departmentId));

                if (conditions.length === 0) {
                        return await db.select().from(roleDepartmentMap);
                }
                return await db
                        .select()
                        .from(roleDepartmentMap)
                        .where(and(...conditions));
        }

        async createRoleDepartmentMapping(
                mapping: InsertRoleDepartmentMap,
        ): Promise<RoleDepartmentMap> {
                const [result] = await db
                        .insert(roleDepartmentMap)
                        .values(mapping)
                        .returning();
                return result;
        }

        async deleteRoleDepartmentMapping(
                roleId: string,
                departmentId: string,
        ): Promise<void> {
                await db
                        .delete(roleDepartmentMap)
                        .where(
                                and(
                                        eq(roleDepartmentMap.roleId, roleId),
                                        eq(roleDepartmentMap.departmentId, departmentId),
                                ),
                        );
        }

        // ============================================
        // EMPLOYEE ROLES (multi-role assignment)
        // ============================================

        async getEmployeeRoles(
                employeeId: string,
        ): Promise<(EmployeeRole & { role: Role })[]> {
                const results = await db
                        .select({
                                employeeRole: employeeRoles,
                                role: roles,
                        })
                        .from(employeeRoles)
                        .innerJoin(roles, eq(employeeRoles.roleId, roles.id))
                        .where(eq(employeeRoles.employeeId, employeeId));

                return results.map((r) => ({
                        ...r.employeeRole,
                        role: r.role,
                }));
        }

        async setEmployeeRoles(
                employeeId: string,
                roleIds: string[],
        ): Promise<void> {
                // Delete existing roles for this employee
                await db
                        .delete(employeeRoles)
                        .where(eq(employeeRoles.employeeId, employeeId));

                // Insert new roles
                if (roleIds.length > 0) {
                        const values = roleIds.map((roleId) => ({
                                employeeId,
                                roleId,
                        }));
                        await db.insert(employeeRoles).values(values);
                }
        }

        async setEmployeeDepartment(
                employeeId: string,
                departmentId: string | null,
        ): Promise<Employee> {
                const [emp] = await db
                        .update(employees)
                        .set({ primaryDepartmentId: departmentId })
                        .where(eq(employees.id, employeeId))
                        .returning();
                return emp;
        }

        // ============================================
        // SCHEDULING MODULE
        // ============================================

        async getShifts(options: {
                branchId: string;
                dateFrom: Date;
                dateTo: Date;
                departmentId?: string;
                employeeId?: string;
                status?: "OPEN" | "ASSIGNED";
        }): Promise<ShiftWithDetails[]> {
                const conditions = [
                        eq(shifts.branchId, options.branchId),
                        gte(shifts.startAt, options.dateFrom),
                        lte(shifts.startAt, options.dateTo),
                ];
                if (options.departmentId)
                        conditions.push(eq(shifts.departmentId, options.departmentId));
                if (options.employeeId)
                        conditions.push(eq(shifts.employeeId, options.employeeId));
                if (options.status) conditions.push(eq(shifts.status, options.status));

                const results = await db
                        .select({
                                shift: shifts,
                                employee: employees,
                                department: departments,
                        })
                        .from(shifts)
                        .leftJoin(employees, eq(shifts.employeeId, employees.id))
                        .leftJoin(departments, eq(shifts.departmentId, departments.id))
                        .where(and(...conditions))
                        .orderBy(shifts.startAt);

                // Get required roles for each shift
                const shiftsWithDetails: ShiftWithDetails[] = [];
                for (const r of results) {
                        const requiredRoles = await this.getShiftRequiredRoles(r.shift.id);
                        shiftsWithDetails.push({
                                ...r.shift,
                                employee: r.employee || undefined,
                                department: r.department || undefined,
                                requiredRoles,
                        });
                }
                return shiftsWithDetails;
        }

        async getShift(id: string): Promise<ShiftWithDetails | undefined> {
                const [result] = await db
                        .select({
                                shift: shifts,
                                employee: employees,
                                department: departments,
                        })
                        .from(shifts)
                        .leftJoin(employees, eq(shifts.employeeId, employees.id))
                        .leftJoin(departments, eq(shifts.departmentId, departments.id))
                        .where(eq(shifts.id, id));

                if (!result) return undefined;

                const requiredRoles = await this.getShiftRequiredRoles(id);
                return {
                        ...result.shift,
                        employee: result.employee || undefined,
                        department: result.department || undefined,
                        requiredRoles,
                };
        }

        async getOpenShiftsStartingSoon(
                branchId: string,
                withinHours: number,
        ): Promise<Shift[]> {
                const now = new Date();
                const threshold = new Date(
                        now.getTime() + withinHours * 60 * 60 * 1000,
                );
                return await db
                        .select()
                        .from(shifts)
                        .where(
                                and(
                                        eq(shifts.branchId, branchId),
                                        eq(shifts.status, "OPEN"),
                                        gte(shifts.startAt, now),
                                        lte(shifts.startAt, threshold),
                                ),
                        )
                        .orderBy(shifts.startAt);
        }

        async getShiftsNeedingCoverage(branchId?: string, tenantId?: string): Promise<Shift[]> {
                const conditions = [eq(shifts.needsCoverage, true)];
                if (branchId) conditions.push(eq(shifts.branchId, branchId));
                // The route holds the read to the caller's park group (S2-17b
                // round 5 review, F1); the Attention engine names a branch.
                if (tenantId !== undefined) conditions.push(eq(shifts.tenantId, tenantId));
                return await db
                        .select()
                        .from(shifts)
                        .where(and(...conditions))
                        .orderBy(shifts.startAt);
        }

        async createShift(
                shift: InsertShift,
                requiredRoleIds: string[],
        ): Promise<Shift> {
                const [newShift] = await db
                        .insert(shifts)
                        .values({
                                ...shift,
                                status: shift.employeeId ? "ASSIGNED" : "OPEN",
                        })
                        .returning();

                // Insert required roles
                if (requiredRoleIds.length > 0) {
                        await db
                                .insert(shiftRequiredRoles)
                                .values(
                                        requiredRoleIds.map((roleId) => ({
                                                shiftId: newShift.id,
                                                roleId,
                                        })),
                                );
                }
                return newShift;
        }

        async updateShift(
                id: string,
                shift: Partial<InsertShift>,
                requiredRoleIds?: string[],
        ): Promise<Shift> {
                // Update status based on employeeId if it's being changed
                const updateData: Partial<InsertShift> & { updatedAt: Date } = {
                        ...shift,
                        updatedAt: new Date(),
                };
                if ("employeeId" in shift) {
                        updateData.status = shift.employeeId ? "ASSIGNED" : "OPEN";
                        if (shift.employeeId) {
                                updateData.needsCoverage = false;
                        }
                }

                const [updated] = await db
                        .update(shifts)
                        .set(updateData)
                        .where(eq(shifts.id, id))
                        .returning();

                // Update required roles if provided
                if (requiredRoleIds !== undefined) {
                        await db
                                .delete(shiftRequiredRoles)
                                .where(eq(shiftRequiredRoles.shiftId, id));
                        if (requiredRoleIds.length > 0) {
                                await db
                                        .insert(shiftRequiredRoles)
                                        .values(
                                                requiredRoleIds.map((roleId) => ({
                                                        shiftId: id,
                                                        roleId,
                                                })),
                                        );
                        }
                }
                return updated;
        }

        async deleteShift(id: string): Promise<void> {
                await db.delete(shifts).where(eq(shifts.id, id));
        }

        async unassignShiftEmployee(
                id: string,
                needsCoverage = false,
        ): Promise<Shift> {
                const [updated] = await db
                        .update(shifts)
                        .set({
                                employeeId: null,
                                status: "OPEN",
                                needsCoverage,
                                updatedAt: new Date(),
                        })
                        .where(eq(shifts.id, id))
                        .returning();
                return updated;
        }

        async getShiftRequiredRoles(
                shiftId: string,
        ): Promise<(ShiftRequiredRole & { role: Role })[]> {
                const results = await db
                        .select({
                                shiftRequiredRole: shiftRequiredRoles,
                                role: roles,
                        })
                        .from(shiftRequiredRoles)
                        .innerJoin(roles, eq(shiftRequiredRoles.roleId, roles.id))
                        .where(eq(shiftRequiredRoles.shiftId, shiftId));

                return results.map((r) => ({
                        ...r.shiftRequiredRole,
                        role: r.role,
                }));
        }

        // Employee time off
        async getEmployeeTimeOff(options: {
                branchId?: string;
                employeeId?: string;
                dateFrom?: Date;
                dateTo?: Date;
        }): Promise<EmployeeTimeOff[]> {
                const conditions = [];
                if (options.branchId)
                        conditions.push(eq(employeeTimeOff.branchId, options.branchId));
                if (options.employeeId)
                        conditions.push(eq(employeeTimeOff.employeeId, options.employeeId));
                // Use date-only comparison to avoid timezone issues with time components
                if (options.dateFrom) {
                        const fromStr = options.dateFrom.toISOString().split("T")[0];
                        conditions.push(
                                sql`${employeeTimeOff.endDate}::date >= ${fromStr}::date`,
                        );
                }
                if (options.dateTo) {
                        const toStr = options.dateTo.toISOString().split("T")[0];
                        conditions.push(
                                sql`${employeeTimeOff.startDate}::date <= ${toStr}::date`,
                        );
                }

                if (conditions.length === 0) {
                        return await db
                                .select()
                                .from(employeeTimeOff)
                                .orderBy(desc(employeeTimeOff.startDate));
                }
                return await db
                        .select()
                        .from(employeeTimeOff)
                        .where(and(...conditions))
                        .orderBy(desc(employeeTimeOff.startDate));
        }

        async getTimeOffRecord(id: string): Promise<EmployeeTimeOff | undefined> {
                const [record] = await db
                        .select()
                        .from(employeeTimeOff)
                        .where(eq(employeeTimeOff.id, id));
                return record || undefined;
        }

        async getTimeOffForDateRange(
                employeeId: string,
                startDate: Date,
                endDate: Date,
        ): Promise<EmployeeTimeOff[]> {
                return await db
                        .select()
                        .from(employeeTimeOff)
                        .where(
                                and(
                                        eq(employeeTimeOff.employeeId, employeeId),
                                        lte(employeeTimeOff.startDate, endDate),
                                        gte(employeeTimeOff.endDate, startDate),
                                ),
                        );
        }

        async createEmployeeTimeOff(
                timeOff: InsertEmployeeTimeOff,
        ): Promise<EmployeeTimeOff> {
                const [record] = await db
                        .insert(employeeTimeOff)
                        .values(timeOff)
                        .returning();
                return record;
        }

        async updateEmployeeTimeOff(
                id: string,
                updates: Partial<InsertEmployeeTimeOff>,
        ): Promise<EmployeeTimeOff> {
                const [record] = await db
                        .update(employeeTimeOff)
                        .set({ ...updates, updatedAt: new Date() })
                        .where(eq(employeeTimeOff.id, id))
                        .returning();
                return record;
        }

        async deleteEmployeeTimeOff(id: string): Promise<void> {
                await db.delete(employeeTimeOff).where(eq(employeeTimeOff.id, id));
        }

        async deleteTimeOffByEmployeeAndDateRange(
                employeeId: string,
                branchId: string,
                startDate: string,
                executor: DbExecutor = db,
        ): Promise<EmployeeTimeOff[]> {
                const deleted = await executor
                        .delete(employeeTimeOff)
                        .where(
                                and(
                                        eq(employeeTimeOff.employeeId, employeeId),
                                        eq(employeeTimeOff.branchId, branchId),
                                        gte(employeeTimeOff.startDate, new Date(startDate)),
                                ),
                        )
                        .returning();
                return deleted;
        }

        // Coverage rules (for V2)
        async getCoverageRules(branchId: string): Promise<CoverageRule[]> {
                return await db
                        .select()
                        .from(coverageRules)
                        .where(eq(coverageRules.branchId, branchId));
        }

        async createCoverageRule(rule: InsertCoverageRule): Promise<CoverageRule> {
                const [record] = await db
                        .insert(coverageRules)
                        .values(rule)
                        .returning();
                return record;
        }

        async deleteCoverageRule(id: string): Promise<void> {
                await db.delete(coverageRules).where(eq(coverageRules.id, id));
        }

        // Leave policies: each park group's own (S2-17b round 6, migration 0008;
        // plan Q31). Before 0008 a company-wide policy (no branch) one park
        // group wrote set every park group's days-off accrual, and the lists
        // answered every park group's policies.
        async getLeavePolicies(tenantId: string, branchId?: string): Promise<LeavePolicy[]> {
                const own = documentOwnedBy(leavePolicies.tenantId, tenantId, leavePolicies.branchId);
                if (branchId) {
                        return await db
                                .select()
                                .from(leavePolicies)
                                .where(
                                        and(
                                                own,
                                                or(
                                                        eq(leavePolicies.branchId, branchId),
                                                        sql`${leavePolicies.branchId} IS NULL`,
                                                ),
                                        ),
                                )
                                .orderBy(desc(leavePolicies.createdAt));
                }
                return await db
                        .select()
                        .from(leavePolicies)
                        .where(own)
                        .orderBy(desc(leavePolicies.createdAt));
        }

        /** The park group's own leave policy, or nothing — another park group's is the same as none. */
        async getLeavePolicyInParkGroup(id: string, tenantId: string): Promise<LeavePolicy | undefined> {
                const [policy] = await db
                        .select()
                        .from(leavePolicies)
                        .where(and(
                                eq(leavePolicies.id, id),
                                documentOwnedBy(leavePolicies.tenantId, tenantId, leavePolicies.branchId),
                        ));
                return policy;
        }

        async createLeavePolicy(policy: InsertLeavePolicy): Promise<LeavePolicy> {
                const [record] = await db
                        .insert(leavePolicies)
                        .values(policy)
                        .returning();
                return record;
        }

        async updateLeavePolicy(
                id: string,
                updates: Partial<InsertLeavePolicy>,
        ): Promise<LeavePolicy> {
                const [record] = await db
                        .update(leavePolicies)
                        .set({ ...updates, updatedAt: new Date() })
                        .where(eq(leavePolicies.id, id))
                        .returning();
                return record;
        }

        async deleteLeavePolicy(id: string): Promise<void> {
                await db.delete(leavePolicies).where(eq(leavePolicies.id, id));
        }

        async getEmployeeLeaveBalance(employeeId: string): Promise<LeaveBalance> {
                const employee = await this.getEmployee(employeeId);
                if (!employee) {
                        return {
                                employeeId,
                                daysWorked: 0,
                                daysEarned: 0,
                                daysUsed: 0,
                                balance: 0,
                                policyName: null,
                        };
                }

                // The employee's own park group's Days Off type and the one
                // balance engine (SCRUM-560, migration 0018): the branch's own
                // policy, else the company-wide rule (the CHANGE_DAY_OFF type),
                // the balance frozen at the cutover carried forward.
                const dynamic = await employeeDynamicLeaveBalances(employeeId, employee.tenantId, new Date().getFullYear());
                const daysOffBalance = dynamic?.balances.find((balance) => balance.code === "CHANGE_DAY_OFF");

                const daysWorkedResult = await db
                        .select({
                                count: sql<number>`COUNT(DISTINCT ${scheduleAssignments.shiftDate})`,
                        })
                        .from(scheduleAssignments)
                        .where(eq(scheduleAssignments.employeeId, employeeId));
                const daysWorked = Number(daysWorkedResult[0]?.count || 0);

                const daysEarned = daysOffBalance?.earned ?? 0;
                const daysUsed = daysOffBalance?.used ?? 0;
                const balance = daysOffBalance?.balance ?? (daysEarned - daysUsed);
                // The rule the balance was worked out by, as the name said before:
                // the branch's own newest active policy (the engine's pick), else
                // the park group's Days Off type.
                const [branchPolicy] = employee.branchId
                        ? await db
                                .select({ name: leavePolicies.name })
                                .from(leavePolicies)
                                .where(
                                        and(
                                                eq(leavePolicies.tenantId, employee.tenantId),
                                                eq(leavePolicies.branchId, employee.branchId),
                                                eq(leavePolicies.isActive, true),
                                        ),
                                )
                                .orderBy(desc(leavePolicies.effectiveFrom), desc(leavePolicies.createdAt))
                                .limit(1)
                        : [];

                return {
                        employeeId,
                        daysWorked,
                        daysEarned,
                        daysUsed,
                        balance,
                        policyName: branchPolicy?.name || daysOffBalance?.name || null,
                };
        }

        async getBranchEmployeeLeaveBalances(
                branchId: string,
        ): Promise<LeaveBalance[]> {
                const branchEmployees = await db
                        .select()
                        .from(employees)
                        .where(
                                and(
                                        eq(employees.branchId, branchId),
                                        eq(employees.employmentState, "ACTIVE"),
                                ),
                        );

                const balances: LeaveBalance[] = [];
                for (const emp of branchEmployees) {
                        const balance = await this.getEmployeeLeaveBalance(emp.id);
                        balances.push(balance);
                }
                return balances;
        }

        async getEmployeeSickLeaveBalance(
                employeeId: string,
                year?: number,
        ): Promise<SickLeaveBalance> {
                const currentYear = year || new Date().getFullYear();
                const employee = await this.getEmployee(employeeId);

                if (!employee) {
                        return {
                                employeeId,
                                employeeName: "Unknown",
                                year: currentYear,
                                annualEntitlement: 30,
                                proRatedEntitlement: 0,
                                daysUsed: 0,
                                daysRemaining: 0,
                                startDate: null,
                                monthsInYear: 0,
                        };
                }

                // The employee's park group's Sick Leave type (the branch's own
                // policy where it has one) and the one balance engine
                // (SCRUM-560, migration 0018).
                const startDate = employee.startDate;
                const sickType = (await listTenantLeaveTypes(employee.tenantId)).find((type) => type.code === "SICK");
                const dynamic = await employeeDynamicLeaveBalances(employeeId, employee.tenantId, currentYear);
                const sickBalance = dynamic?.balances.find((balance) => balance.code === "SICK");
                const annualDays = sickType?.annualDays ?? 30;
                let monthsInYear = 12;
                if (sickType?.prorateByStartDate && startDate) {
                        const employeeStart = new Date(startDate);
                        if (employeeStart.getFullYear() === currentYear) {
                                monthsInYear = 12 - employeeStart.getMonth();
                        } else if (employeeStart.getFullYear() > currentYear) {
                                monthsInYear = 0;
                        }
                }
                const proRatedEntitlement = sickBalance?.earned ?? 0;
                const daysUsed = sickBalance?.used ?? 0;
                const daysRemaining = Math.max(0, sickBalance?.balance ?? 0);

                return {
                        employeeId,
                        employeeName: employee.fullName,
                        year: currentYear,
                        annualEntitlement: annualDays,
                        proRatedEntitlement,
                        daysUsed,
                        daysRemaining,
                        startDate,
                        monthsInYear,
                };
        }

        async getBranchEmployeeSickLeaveBalances(
                branchId: string,
                year?: number,
        ): Promise<SickLeaveBalance[]> {
                const branchEmployees = await db
                        .select()
                        .from(employees)
                        .where(
                                and(
                                        eq(employees.branchId, branchId),
                                        eq(employees.employmentState, "ACTIVE"),
                                ),
                        );

                const balances: SickLeaveBalance[] = [];
                for (const emp of branchEmployees) {
                        const balance = await this.getEmployeeSickLeaveBalance(
                                emp.id,
                                year,
                        );
                        balances.push(balance);
                }
                return balances;
        }

        // Public holidays methods
        async getPublicHolidays(
                tenantId: string,
                year?: number,
        ): Promise<PublicHoliday[]> {
                const conditions = [eq(publicHolidays.tenantId, tenantId)];
                if (year) {
                        conditions.push(eq(publicHolidays.year, year));
                }
                return db
                        .select()
                        .from(publicHolidays)
                        .where(and(...conditions))
                        .orderBy(publicHolidays.date);
        }

        async createPublicHoliday(
                data: InsertPublicHoliday,
        ): Promise<PublicHoliday> {
                const [holiday] = await db
                        .insert(publicHolidays)
                        .values(data)
                        .returning();
                return holiday;
        }

        /** The park group's own public holiday, or nothing (round 6, Q40). */
        async getPublicHolidayInParkGroup(id: string, tenantId: string): Promise<PublicHoliday | undefined> {
                const [holiday] = await db
                        .select()
                        .from(publicHolidays)
                        .where(and(eq(publicHolidays.id, id), eq(publicHolidays.tenantId, tenantId)));
                return holiday;
        }

        async updatePublicHoliday(
                id: string,
                data: Partial<InsertPublicHoliday>,
        ): Promise<PublicHoliday> {
                const [holiday] = await db
                        .update(publicHolidays)
                        .set({ ...data, updatedAt: new Date() })
                        .where(eq(publicHolidays.id, id))
                        .returning();
                return holiday;
        }

        async deletePublicHoliday(id: string): Promise<void> {
                await db.delete(publicHolidays).where(eq(publicHolidays.id, id));
        }

        // Eligibility helpers
        async getEligibleEmployeesForShift(shiftId: string): Promise<Employee[]> {
                // Get the shift's required roles
                const requiredRoles = await this.getShiftRequiredRoles(shiftId);
                if (requiredRoles.length === 0) return [];

                const roleIds = requiredRoles.map((r) => r.roleId);
                const shift = await db
                        .select()
                        .from(shifts)
                        .where(eq(shifts.id, shiftId))
                        .then((r) => r[0]);
                if (!shift) return [];

                // Get employees who have ANY of the required roles and are in the same branch
                const eligibleEmployeeIds = await db
                        .selectDistinct({ id: employeeRoles.employeeId })
                        .from(employeeRoles)
                        .where(inArray(employeeRoles.roleId, roleIds));

                if (eligibleEmployeeIds.length === 0) return [];

                const ids = eligibleEmployeeIds.map((e) => e.id);

                // Get employees in the same branch who are active
                const eligibleEmployees = await db
                        .select()
                        .from(employees)
                        .where(
                                and(
                                        inArray(employees.id, ids),
                                        eq(employees.branchId, shift.branchId),
                                        eq(employees.employmentState, "ACTIVE"),
                                ),
                        );

                // Filter out employees who are on time off during the shift
                const result: Employee[] = [];
                for (const emp of eligibleEmployees) {
                        const timeOff = await this.getTimeOffForDateRange(
                                emp.id,
                                shift.startAt,
                                shift.endAt,
                        );
                        if (timeOff.length === 0) {
                                result.push(emp);
                        }
                }
                return result;
        }

        async getEmployeeShiftsOnDate(
                employeeId: string,
                date: Date,
        ): Promise<Shift[]> {
                const startOfDay = new Date(date);
                startOfDay.setHours(0, 0, 0, 0);
                const endOfDay = new Date(date);
                endOfDay.setHours(23, 59, 59, 999);

                return await db
                        .select()
                        .from(shifts)
                        .where(
                                and(
                                        eq(shifts.employeeId, employeeId),
                                        gte(shifts.startAt, startOfDay),
                                        lte(shifts.startAt, endOfDay),
                                ),
                        )
                        .orderBy(shifts.startAt);
        }

        // ============================================
        // EMPLOYEE PRESENCE (Directory API)
        // ============================================

        async getEmployeePresence(
                employeeId: string,
                database: Pick<typeof db, "insert" | "select"> = db,
        ): Promise<EmployeePresence | undefined> {
                const [presence] = await database
                        .select()
                        .from(employeePresence)
                        .where(eq(employeePresence.employeeId, employeeId));
                return presence || undefined;
        }

        async upsertEmployeePresence(
                presence: InsertEmployeePresence,
        ): Promise<EmployeePresence> {
                const [result] = await db
                        .insert(employeePresence)
                        .values({ ...presence, updatedAt: new Date() })
                        .onConflictDoUpdate({
                                target: employeePresence.employeeId,
                                set: { ...presence, updatedAt: new Date() },
                        })
                        .returning();
                return result;
        }

        async updatePresenceOnClockIn(
                employeeId: string,
                branchId: string,
                eventTime: Date,
                tenantId: string,
                database: Pick<typeof db, "insert" | "select"> = db,
        ): Promise<EmployeePresence> {
                // Check if this event is newer than the last recorded event to avoid backdated updates
                const existing = await this.getEmployeePresence(employeeId, database);
                if (
                        existing &&
                        existing.lastEventAt &&
                        eventTime < existing.lastEventAt
                ) {
                        // Backdated event - don't update current presence state, just return existing
                        return existing;
                }

                const [result] = await database
                        .insert(employeePresence)
                        .values({
                                employeeId,
                                tenantId,
                                isClockedIn: true,
                                currentWorkBranchId: branchId,
                                lastInAt: eventTime,
                                lastEventAt: eventTime,
                                lastEventType: "IN",
                                updatedAt: new Date(),
                        })
                        .onConflictDoUpdate({
                                target: employeePresence.employeeId,
                                set: {
                                        isClockedIn: true,
                                        currentWorkBranchId: branchId,
                                        lastInAt: eventTime,
                                        lastEventAt: eventTime,
                                        lastEventType: "IN",
                                        updatedAt: new Date(),
                                },
                        })
                        .returning();
                return result;
        }

        async updatePresenceOnClockOut(
                employeeId: string,
                eventTime: Date,
                tenantId: string,
                database: Pick<typeof db, "insert" | "select"> = db,
        ): Promise<EmployeePresence> {
                // Check if this event is newer than the last recorded event to avoid backdated updates
                const existing = await this.getEmployeePresence(employeeId, database);
                if (
                        existing &&
                        existing.lastEventAt &&
                        eventTime < existing.lastEventAt
                ) {
                        // Backdated event - don't update current presence state, just return existing
                        return existing;
                }

                const [result] = await database
                        .insert(employeePresence)
                        .values({
                                employeeId,
                                tenantId,
                                isClockedIn: false,
                                currentWorkBranchId: null,
                                lastOutAt: eventTime,
                                lastEventAt: eventTime,
                                lastEventType: "OUT",
                                updatedAt: new Date(),
                        })
                        .onConflictDoUpdate({
                                target: employeePresence.employeeId,
                                set: {
                                        isClockedIn: false,
                                        currentWorkBranchId: null,
                                        lastOutAt: eventTime,
                                        lastEventAt: eventTime,
                                        lastEventType: "OUT",
                                        updatedAt: new Date(),
                                },
                        })
                        .returning();
                return result;
        }

        // Directory API helpers. Each answers for one park group (S2-17b round
        // 4a): the caller's key names it (server/directory/hrReadAuth.ts).
        async getDirectoryEmployee(
                employeeId: string,
                tenantId: string,
        ): Promise<
                | {
                                employee: Employee;
                                person: Person | null;
                                branch: Branch | null;
                                department: Department | null;
                                roles: Role[];
                                presence: EmployeePresence | null;
                  }
                | undefined
        > {
                const [employee] = await db
                        .select()
                        .from(employees)
                        .where(and(eq(employees.id, employeeId), eq(employees.tenantId, tenantId)));
                if (!employee) return undefined;

                const person = employee.personId
                        ? (
                                        await db
                                                .select()
                                                .from(people)
                                                .where(eq(people.id, employee.personId))
                                )[0] || null
                        : null;

                const branch = employee.branchId
                        ? (
                                        await db
                                                .select()
                                                .from(branches)
                                                .where(and(eq(branches.id, employee.branchId), eq(branches.tenantId, tenantId)))
                                )[0] || null
                        : null;

                const department = employee.primaryDepartmentId
                        ? (
                                        await db
                                                .select()
                                                .from(departments)
                                                .where(and(
                                                        eq(departments.id, employee.primaryDepartmentId),
                                                        eq(departments.tenantId, tenantId),
                                                ))
                                )[0] || null
                        : null;

                const empRoles = await db
                        .select({ role: roles })
                        .from(employeeRoles)
                        .innerJoin(roles, eq(employeeRoles.roleId, roles.id))
                        .where(and(eq(employeeRoles.employeeId, employeeId), eq(roles.tenantId, tenantId)));

                const presence = await this.getEmployeePresence(employeeId);

                return {
                        employee,
                        person,
                        branch,
                        department,
                        roles: empRoles.map((r) => r.role),
                        presence: presence || null,
                };
        }

        async searchDirectoryEmployees(
                query: string,
                limit: number,
                tenantId: string,
        ): Promise<
                { employee: Employee; person: Person | null; branch: Branch | null }[]
        > {
                const searchPattern = `%${query}%`;
                const employeeResults = await db
                        .select()
                        .from(employees)
                        .where(and(
                                eq(employees.tenantId, tenantId),
                                or(
                                        ilike(employees.fullName, searchPattern),
                                        ilike(employees.email, searchPattern),
                                ),
                        ))
                        .limit(limit);

                const results: {
                        employee: Employee;
                        person: Person | null;
                        branch: Branch | null;
                }[] = [];
                for (const emp of employeeResults) {
                        const person = emp.personId
                                ? (
                                                await db
                                                        .select()
                                                        .from(people)
                                                        .where(eq(people.id, emp.personId))
                                        )[0] || null
                                : null;
                        const branch = emp.branchId
                                ? (
                                                await db
                                                        .select()
                                                        .from(branches)
                                                        .where(and(eq(branches.id, emp.branchId), eq(branches.tenantId, tenantId)))
                                        )[0] || null
                                : null;
                        results.push({ employee: emp, person, branch });
                }

                return results;
        }

        async getDirectoryBranchRoster(
                branchId: string,
                status: string | undefined,
                tenantId: string,
        ): Promise<
                {
                        employee: Employee;
                        person: Person | null;
                        department: Department | null;
                        roles: Role[];
                        presence: EmployeePresence | null;
                }[]
        > {
                const conditions = [eq(employees.branchId, branchId), eq(employees.tenantId, tenantId)];
                if (status) {
                        conditions.push(eq(employees.employmentState, status as any));
                }

                const employeeList = await db
                        .select()
                        .from(employees)
                        .where(and(...conditions));

                const results: {
                        employee: Employee;
                        person: Person | null;
                        department: Department | null;
                        roles: Role[];
                        presence: EmployeePresence | null;
                }[] = [];
                for (const emp of employeeList) {
                        const person = emp.personId
                                ? (
                                                await db
                                                        .select()
                                                        .from(people)
                                                        .where(eq(people.id, emp.personId))
                                        )[0] || null
                                : null;

                        const department = emp.primaryDepartmentId
                                ? (
                                                await db
                                                        .select()
                                                        .from(departments)
                                                        .where(and(
                                                                eq(departments.id, emp.primaryDepartmentId),
                                                                eq(departments.tenantId, tenantId),
                                                        ))
                                        )[0] || null
                                : null;

                        const empRoles = await db
                                .select({ role: roles })
                                .from(employeeRoles)
                                .innerJoin(roles, eq(employeeRoles.roleId, roles.id))
                                .where(and(eq(employeeRoles.employeeId, emp.id), eq(roles.tenantId, tenantId)));

                        const presence = await this.getEmployeePresence(emp.id);

                        results.push({
                                employee: emp,
                                person,
                                department,
                                roles: empRoles.map((r) => r.role),
                                presence: presence || null,
                        });
                }

                return results;
        }

        // ============================================
        // RECONCILIATION HELPERS
        // ============================================

        /**
         * SCRUM-1074: the "currently clocked in" marker is switched off where a later clock-out is on
         * record for that person (the midnight auto clock-out writes the event and left the marker on,
         * so the same people were called stuck at every check). No clock record is changed.
         */
        async closeStalePresenceMarkers(tenantId?: string): Promise<number> {
                const result = await db.execute(sql`
                        update employee_presence p
                        set is_clocked_in = false, last_out_at = s.out_at, last_event_at = s.out_at,
                            last_event_type = 'OUT', current_work_branch_id = null, updated_at = now()
                        from (select employee_id, max(event_time) as out_at from time_events where event_type = 'OUT' group by employee_id) s
                        where p.employee_id = s.employee_id and p.is_clocked_in and p.last_in_at is not null and s.out_at > p.last_in_at
                        ${tenantId ? sql`and p.tenant_id = ${tenantId}` : sql``}`);
                return (result as { rowCount?: number | null }).rowCount ?? 0;
        }

        /**
         * SCRUM-1074: one open "Stuck clock-in" alert per person. A check updates the alert it already
         * raised instead of adding another, closes a repeat, and closes the alert of anybody who is no
         * longer stuck. (These alerts carry no rule key, so the attention engine's own sweep leaves them.)
         */
        async syncStuckClockInAlerts(stuck: EmployeePresence[], hours: number, tenantId?: string): Promise<{ created: number; updated: number; resolved: number }> {
                const open = await db
                        .select({ id: attentionItems.id, employeeId: attentionItems.employeeId, description: attentionItems.description })
                        .from(attentionItems)
                        .where(and(
                                eq(attentionItems.type, "TIMEKEEPING_STUCK_CLOCK_IN"),
                                eq(attentionItems.status, "open"),
                                sql`${attentionItems.title} like 'Stuck clock-in%'`,
                                tenantId ? eq(attentionItems.tenantId, tenantId) : undefined,
                        ))
                        .orderBy(attentionItems.createdAt);
                const byEmployee = new Map<string, typeof open>();
                for (const item of open) if (item.employeeId) byEmployee.set(item.employeeId, [...(byEmployee.get(item.employeeId) ?? []), item]);
                const close = (id: string) => db.update(attentionItems).set({ status: "resolved", resolvedAt: new Date(), updatedAt: new Date() }).where(eq(attentionItems.id, id));
                let created = 0, updated = 0, resolved = 0;
                const stuckIds = new Set(stuck.map((presence) => presence.employeeId));
                for (const presence of stuck) {
                        const description = `Employee has been clocked in for over ${hours} hours without clocking out. Last clock-in: ${presence.lastInAt?.toISOString() || "unknown"}`;
                        const [first, ...repeats] = byEmployee.get(presence.employeeId) ?? [];
                        if (!first) {
                                await this.createAttentionItem({ tenantId: presence.tenantId, type: "TIMEKEEPING_STUCK_CLOCK_IN", severity: "high", employeeId: presence.employeeId,
                                        branchId: presence.currentWorkBranchId || undefined, title: `Stuck clock-in: over ${hours} hours`, description });
                                created++;
                                continue;
                        }
                        if (first.description !== description) { await db.update(attentionItems).set({ description, updatedAt: new Date() }).where(eq(attentionItems.id, first.id)); updated++; }
                        for (const repeat of repeats) { await close(repeat.id); resolved++; }
                }
                for (const item of open) if (item.employeeId && !stuckIds.has(item.employeeId)) { await close(item.id); resolved++; }
                return { created, updated, resolved };
        }

        async getStuckClockIns(
                hoursThreshold: number,
                tenantId?: string,
        ): Promise<EmployeePresence[]> {
                const cutoffTime = new Date(
                        Date.now() - hoursThreshold * 60 * 60 * 1000,
                );

                return db
                        .select()
                        .from(employeePresence)
                        .where(
                                and(
                                        eq(employeePresence.isClockedIn, true),
                                        lt(employeePresence.lastInAt, cutoffTime),
                                        tenantId ? eq(employeePresence.tenantId, tenantId) : undefined,
                                ),
                        );
        }

        async repairPresenceMismatches(tenantId?: string): Promise<{
                mismatches: number;
                repairs: number;
                anomalies: number;
        }> {
                let mismatches = 0;
                let repairs = 0;
                let anomalies = 0;

                const allPresence = await db
                        .select()
                        .from(employeePresence)
                        .where(tenantId ? eq(employeePresence.tenantId, tenantId) : undefined);

                for (const presence of allPresence) {
                        if (
                                !presence.isClockedIn &&
                                presence.currentWorkBranchId !== null
                        ) {
                                await db
                                        .update(employeePresence)
                                        .set({ currentWorkBranchId: null, updatedAt: new Date() })
                                        .where(
                                                eq(employeePresence.employeeId, presence.employeeId),
                                        );
                                mismatches++;
                                repairs++;
                        }

                        if (presence.isClockedIn && presence.currentWorkBranchId === null) {
                                mismatches++;
                                const lastInEvent = await db
                                        .select()
                                        .from(timeEvents)
                                        .where(
                                                and(
                                                        eq(timeEvents.employeeId, presence.employeeId),
                                                        eq(timeEvents.eventType, "IN"),
                                                ),
                                        )
                                        .orderBy(desc(timeEvents.eventTime))
                                        .limit(1);

                                if (lastInEvent.length > 0) {
                                        const lastOutEvent = await db
                                                .select()
                                                .from(timeEvents)
                                                .where(
                                                        and(
                                                                eq(timeEvents.employeeId, presence.employeeId),
                                                                eq(timeEvents.eventType, "OUT"),
                                                                gt(
                                                                        timeEvents.eventTime,
                                                                        lastInEvent[0].eventTime,
                                                                ),
                                                        ),
                                                )
                                                .limit(1);

                                        if (lastOutEvent.length === 0) {
                                                await db
                                                        .update(employeePresence)
                                                        .set({
                                                                currentWorkBranchId: lastInEvent[0].branchId,
                                                                updatedAt: new Date(),
                                                        })
                                                        .where(
                                                                eq(
                                                                        employeePresence.employeeId,
                                                                        presence.employeeId,
                                                                ),
                                                        );
                                                repairs++;
                                        } else {
                                                await db
                                                        .update(employeePresence)
                                                        .set({
                                                                isClockedIn: false,
                                                                currentWorkBranchId: null,
                                                                updatedAt: new Date(),
                                                        })
                                                        .where(
                                                                eq(
                                                                        employeePresence.employeeId,
                                                                        presence.employeeId,
                                                                ),
                                                        );
                                                repairs++;
                                        }
                                } else {
                                        await db
                                                .update(employeePresence)
                                                .set({
                                                        isClockedIn: false,
                                                        currentWorkBranchId: null,
                                                        updatedAt: new Date(),
                                                })
                                                .where(
                                                        eq(
                                                                employeePresence.employeeId,
                                                                presence.employeeId,
                                                        ),
                                                );
                                        anomalies++;
                                }
                        }
                }

                return { mismatches, repairs, anomalies };
        }

        async transitionLeavingToLeft(today: Date, tenantId?: string): Promise<number> {
                // One park group's leavers when a tenant is given; every park group's otherwise.
                const inParkGroup = tenantId ? eq(employees.tenantId, tenantId) : undefined;
                // SCRUM-794: a profile with an Onboard Again employment planned
                // is not leaving the company: its login, status and the shifts
                // already added from the planned start date stay, and the night
                // batch starts the new employment on its start date instead.
                const notOnboardingAgain = sql`not exists (
                        select 1 from employee_engagements g
                         where g.employee_id = "employees"."id" and g.status = 'planned')`;

                // Delete future schedule assignments for employees transitioning to LEFT
                await db.delete(scheduleAssignments).where(
                        and(
                                inArray(
                                        scheduleAssignments.employeeId,
                                        db
                                                .select({ id: employees.id })
                                                .from(employees)
                                                .where(
                                                        and(
                                                                eq(employees.employmentState, "LEAVING"),
                                                                lt(employees.lastWorkingDay, today),
                                                                inParkGroup,
                                                                notOnboardingAgain,
                                                        ),
                                                ),
                                ),
                                gt(scheduleAssignments.shiftDate, today),
                                // SCRUM-1038: a single shift a former employee was
                                // invited to is not a shift of the ending employment.
                                sql`not exists (select 1 from single_shift_invitations i
                                                 where i.assignment_id = ${scheduleAssignments.id})`,
                        ),
                );

                // Clock out employees transitioning to LEFT
                await db
                        .update(employeePresence)
                        .set({ isClockedIn: false })
                        .where(
                                inArray(
                                        employeePresence.employeeId,
                                        db
                                                .select({ id: employees.id })
                                                .from(employees)
                                                .where(
                                                        and(
                                                                eq(employees.employmentState, "LEAVING"),
                                                                lt(employees.lastWorkingDay, today),
                                                                inParkGroup,
                                                                notOnboardingAgain,
                                                        ),
                                                ),
                                ),
                        );

                const result = await db
                        .update(employees)
                        .set({
                                employmentState: "LEFT",
                        })
                        .where(
                                and(
                                        eq(employees.employmentState, "LEAVING"),
                                        lt(employees.lastWorkingDay, today),
                                        inParkGroup,
                                        notOnboardingAgain,
                                ),
                        )
                        .returning();

                // SCRUM-794: an offboarding with a later last working day left
                // the profile's status as it was (it worked until then); once the
                // day has passed the employment has ended, so the status follows
                // the offboarding: resigned or terminated. Profiles offboarded
                // before this rule already carry that status and are untouched.
                await db.execute(sql`
                        update employees e
                           set status = case when lower(o.offboarding_type) like 'termin%' then 'terminated' else 'resigned' end,
                               updated_at = now()
                          from (select distinct on (employee_id) employee_id, offboarding_type
                                  from employee_offboarding
                                 where reonboarded_at is null
                                 order by employee_id, created_at desc) o
                         where o.employee_id = e.id
                           and e.status = 'active'
                           and e.employment_state = 'LEFT'
                           and e.last_working_day < (${today.toISOString()}::timestamptz at time zone 'UTC')
                           ${tenantId ? sql`and e.tenant_id = ${tenantId}` : sql``}
                           and not exists (select 1 from employee_engagements g
                                            where g.employee_id = e.id and g.status = 'planned')`);

                return result.length;
        }

        async getPlannedEngagements(
                employeeIds: string[],
                executor: DbExecutor = db,
                tenantId?: string,
        ): Promise<Map<string, EmployeeEngagement>> {
                const found = new Map<string, EmployeeEngagement>();
                if (employeeIds.length === 0) return found;
                const rows = await executor
                        .select()
                        .from(employeeEngagements)
                        .where(
                                and(
                                        inArray(employeeEngagements.employeeId, employeeIds),
                                        eq(employeeEngagements.status, "planned"),
                                        tenantId ? eq(employeeEngagements.tenantId, tenantId) : undefined,
                                ),
                        );
                for (const row of rows) found.set(row.employeeId, row);
                return found;
        }

        // ============================================
        // WEEK-BASED SCHEDULING (Planday-style)
        // ============================================

        async getWeekPlan(
                branchId: string,
                weekStartDate: string, requestedTenantId?: string,
        ): Promise<ScheduleWeekPlanWithDetails | undefined> {
                // Query for week plan - may not exist yet (created on-demand when user creates assignments)
                const [weekPlan] = await db
                        .select()
                        .from(scheduleWeekPlans)
                        .where(
                                and(and(
                                        eq(scheduleWeekPlans.branchId, branchId),
                                        eq(scheduleWeekPlans.weekStartDate, weekStartDate),
                                ), scheduleParkPredicate("schedule_week_plans", requestedTenantId)),
                        );

                const [branch] = await db
                        .select()
                        .from(branches)
                        .where(and(eq(branches.id, branchId), scheduleParkPredicate("branches", requestedTenantId)));

                // Query shift rows by branch + date range overlap instead of weekPlanId
                // A shift row is active for a week if: activeFromDate <= weekEnd AND (activeUntilDate IS NULL OR activeUntilDate >= weekStart)
                const weekEnd = new Date(weekStartDate);
                weekEnd.setDate(weekEnd.getDate() + 6);
                const weekEndStr = weekEnd.toISOString().split("T")[0];

                const shiftRowsData = await db
                        .select()
                        .from(scheduleShiftRows)
                        .where(
                                and(and(
                                        eq(scheduleShiftRows.branchId, branchId),
                                        or(
                                                isNull(scheduleShiftRows.activeFromDate),
                                                sql`${scheduleShiftRows.activeFromDate} <= ${weekEndStr}::date`,
                                        ),
                                        or(
                                                isNull(scheduleShiftRows.activeUntilDate),
                                                sql`${scheduleShiftRows.activeUntilDate} >= ${weekStartDate}::date`,
                                        ),
                                ), scheduleParkPredicate("schedule_shift_rows", requestedTenantId)),
                        )
                        .orderBy(scheduleShiftRows.rowOrder);

                const shiftRows: ScheduleShiftRowWithDetails[] = await Promise.all(
                        shiftRowsData.map(async (row) => {
                                const [dept] = await db
                                        .select()
                                        .from(departments)
                                        .where(and(eq(departments.id, row.departmentId), scheduleParkPredicate("departments", requestedTenantId)));

                                const rolesData = await db
                                        .select({
                                                id: scheduleShiftRowRoles.id,
                                                shiftRowId: scheduleShiftRowRoles.shiftRowId,
                                                roleId: scheduleShiftRowRoles.roleId,
                                                role: roles,
                                        })
                                        .from(scheduleShiftRowRoles)
                                        .leftJoin(roles, and(eq(scheduleShiftRowRoles.roleId, roles.id), scheduleParkPredicate("roles", requestedTenantId)))
                                        .where(and(eq(scheduleShiftRowRoles.shiftRowId, row.id), scheduleParkPredicate("schedule_shift_row_roles", requestedTenantId)));

                                // Only fetch assignments if a week plan exists for this week
                                const assignmentsData = weekPlan
                                        ? await db
                                                        .select({
                                                                id: scheduleAssignments.id,
                                                                weekPlanId: scheduleAssignments.weekPlanId,
                                                                shiftRowId: scheduleAssignments.shiftRowId,
                                                                shiftDate: scheduleAssignments.shiftDate,
                                                                assigneeType: scheduleAssignments.assigneeType,
                                                                employeeId: scheduleAssignments.employeeId,
                                                                casualWorkerId:
                                                                        scheduleAssignments.casualWorkerId,
                                                                dailyRateSnapshot:
                                                                        scheduleAssignments.dailyRateSnapshot,
                                                                assignedAt: scheduleAssignments.assignedAt,
                                                                assignedBy: scheduleAssignments.assignedBy,
                                                                isBorrowed: scheduleAssignments.isBorrowed,
                                                                borrowedFromBranchId:
                                                                        scheduleAssignments.borrowedFromBranchId,
                                                                roleId: scheduleAssignments.roleId,
                                                                employee: employees,
                                                                casualWorker: casualWorkers,
                                                        })
                                                        .from(scheduleAssignments)
                                                        .leftJoin(
                                                                employees,
                                                                and(eq(
                                                                        scheduleAssignments.employeeId,
                                                                        employees.id,
                                                                ), scheduleParkPredicate("employees", requestedTenantId)),
                                                        )
                                                        .leftJoin(
                                                                casualWorkers,
                                                                and(eq(
                                                                        scheduleAssignments.casualWorkerId,
                                                                        casualWorkers.id,
                                                                ), scheduleParkPredicate("casual_workers", requestedTenantId)),
                                                        )
                                                        .where(
                                                                and(and(
                                                                        eq(scheduleAssignments.shiftRowId, row.id),
                                                                        eq(
                                                                                scheduleAssignments.weekPlanId,
                                                                                weekPlan.id,
                                                                        ),
                                                                ), scheduleParkPredicate("schedule_assignments", requestedTenantId)),
                                                        )
                                        : [];

                                const breaksData = await db
                                        .select()
                                        .from(scheduleShiftBreaks)
                                        .where(and(eq(scheduleShiftBreaks.shiftRowId, row.id), scheduleParkPredicate("schedule_shift_breaks", requestedTenantId)));

                                return {
                                        ...row,
                                        department: dept,
                                        roles: rolesData.map((r) => ({
                                                id: r.id,
                                                shiftRowId: r.shiftRowId,
                                                roleId: r.roleId,
                                                role: r.role || undefined,
                                        })),
                                        assignments: assignmentsData.map((a) => ({
                                                id: a.id,
                                                weekPlanId: a.weekPlanId,
                                                shiftRowId: a.shiftRowId,
                                                shiftDate: a.shiftDate,
                                                assigneeType: a.assigneeType,
                                                employeeId: a.employeeId,
                                                casualWorkerId: a.casualWorkerId,
                                                dailyRateSnapshot: a.dailyRateSnapshot,
                                                assignedAt: a.assignedAt,
                                                assignedBy: a.assignedBy,
                                                isBorrowed: a.isBorrowed,
                                                borrowedFromBranchId: a.borrowedFromBranchId,
                                                roleId: a.roleId,
                                                employee: a.employee || undefined,
                                                casualWorker: a.casualWorker || undefined,
                                        })),
                                        breaks: breaksData,
                                };
                        }),
                );

                const shiftGroupsData = await db
                        .select()
                        .from(shiftGroups)
                        .where(
                                and(and(
                                        eq(shiftGroups.branchId, branchId),
                                        eq(shiftGroups.isActive, true),
                                ), scheduleParkPredicate("shift_groups", requestedTenantId)),
                        )
                        .orderBy(shiftGroups.sortOrder);

                console.log(
                        `[getWeekPlan] week=${weekStartDate} weekPlanExists=${!!weekPlan} shiftGroups=${shiftGroupsData.length} shiftRows=${shiftRowsData.length}`,
                );

                return {
                        ...(weekPlan || {}),
                        branch,
                        shiftRows,
                        shiftGroups: shiftGroupsData,
                };
        }

        async getOrCreateWeekPlan(
                branchId: string,
                weekStartDate: string,
                userId?: string, requestedTenantId?: string,
        ): Promise<ScheduleWeekPlan> {
                return db.transaction(async (tx) => {
                        // A manager can save two cells into the same previously empty week at once.
                        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${branchId}), hashtext(${weekStartDate}))`);
                        const [existing] = await tx
                                .select()
                                .from(scheduleWeekPlans)
                                .where(
                                        and(and(
                                                eq(scheduleWeekPlans.branchId, branchId),
                                                eq(scheduleWeekPlans.weekStartDate, weekStartDate),
                                        ), scheduleParkPredicate("schedule_week_plans", requestedTenantId)),
                                );

                        if (existing) return existing;

                        // Get tenant_id from the branch
                        const [branch] = await tx
                                .select()
                                .from(branches)
                                .where(and(eq(branches.id, branchId), scheduleParkPredicate("branches", requestedTenantId)));
                        if (!branch) throw new Error("Branch not found");

                        const [newPlan] = await tx
                                .insert(scheduleWeekPlans)
                                .values(scheduleOwnedValues({
                                        tenantId: branch.tenantId,
                                        branchId,
                                        weekStartDate,
                                        createdBy: userId,
                                }, requestedTenantId))
                                .returning();

                        return newPlan;
                });
        }

        async snapshotWeekPlan(weekPlanId: string, requestedTenantId?: string): Promise<any> {
                const [weekPlan] = await db
                        .select()
                        .from(scheduleWeekPlans)
                        .where(and(eq(scheduleWeekPlans.id, weekPlanId), scheduleParkPredicate("schedule_week_plans", requestedTenantId)));
                if (!weekPlan) return null;

                // Query shift rows by branch + date range overlap for this week
                const wpStart =
                        typeof weekPlan.weekStartDate === "string"
                                ? weekPlan.weekStartDate
                                : weekPlan.weekStartDate.toISOString().split("T")[0];
                const wpEnd = new Date(wpStart);
                wpEnd.setDate(wpEnd.getDate() + 6);
                const wpEndStr = wpEnd.toISOString().split("T")[0];

                const shiftRows = await db
                        .select()
                        .from(scheduleShiftRows)
                        .where(
                                and(and(
                                        eq(scheduleShiftRows.branchId, weekPlan.branchId),
                                        or(
                                                isNull(scheduleShiftRows.activeFromDate),
                                                sql`${scheduleShiftRows.activeFromDate} <= ${wpEndStr}::date`,
                                        ),
                                        or(
                                                isNull(scheduleShiftRows.activeUntilDate),
                                                sql`${scheduleShiftRows.activeUntilDate} >= ${wpStart}::date`,
                                        ),
                                ), scheduleParkPredicate("schedule_shift_rows", requestedTenantId)),
                        );

                const rowIds = shiftRows.map((r) => r.id);
                const assignments =
                        rowIds.length > 0
                                ? await db
                                                .select()
                                                .from(scheduleAssignments)
                                                .where(
                                                        and(and(
                                                                inArray(scheduleAssignments.shiftRowId, rowIds),
                                                                gte(scheduleAssignments.shiftDate, wpStart),
                                                                lte(scheduleAssignments.shiftDate, wpEndStr),
                                                        ), scheduleParkPredicate("schedule_assignments", requestedTenantId)),
                                                )
                                : [];
                const rowRoles =
                        rowIds.length > 0
                                ? await db
                                                .select()
                                                .from(scheduleShiftRowRoles)
                                                .where(
                                                        and(inArray(scheduleShiftRowRoles.shiftRowId, rowIds), scheduleParkPredicate("schedule_shift_row_roles", requestedTenantId)),
                                                )
                                : [];

                const assignmentIds = assignments.map((a) => a.id);
                const breaks =
                        assignmentIds.length > 0
                                ? await db
                                                .select()
                                                .from(scheduleShiftBreaks)
                                                .where(and(inArray(scheduleShiftBreaks.assignmentId, assignmentIds), scheduleParkPredicate("schedule_shift_breaks", requestedTenantId)))
                                : [];

                return { weekPlan, shiftRows, assignments, rowRoles, breaks };
        }

        async snapshotByDepartmentAndWeek(
                branchId: string,
                departmentId: string,
                weekStart: string,
                weekEnd: string, requestedTenantId?: string,
        ): Promise<{ shiftRows: any[]; assignments: any[]; breaks: any[]; dutyBlocks: any[]; timeOff: any[]; meta: { branchId: string; departmentId: string; weekStart: string; weekEnd: string } }> {
                // Get shift rows that belong to this branch AND this department, active during the week
                const deptRows = await db
                        .select()
                        .from(scheduleShiftRows)
                        .where(
                                and(and(
                                        eq(scheduleShiftRows.branchId, branchId),
                                        eq(scheduleShiftRows.departmentId, departmentId),
                                        or(
                                                isNull(scheduleShiftRows.activeFromDate),
                                                sql`${scheduleShiftRows.activeFromDate} <= ${weekEnd}::date`,
                                        ),
                                        or(
                                                isNull(scheduleShiftRows.activeUntilDate),
                                                sql`${scheduleShiftRows.activeUntilDate} >= ${weekStart}::date`,
                                        ),
                                ), scheduleParkPredicate("schedule_shift_rows", requestedTenantId)),
                        );

                const rowIds = deptRows.map((r) => r.id);

                // All assignments on these department shift rows within the date range
                const assignments =
                        rowIds.length > 0
                                ? await db
                                                .select()
                                                .from(scheduleAssignments)
                                                .where(
                                                        and(and(
                                                                inArray(scheduleAssignments.shiftRowId, rowIds),
                                                                gte(scheduleAssignments.shiftDate, weekStart),
                                                                lte(scheduleAssignments.shiftDate, weekEnd),
                                                        ), scheduleParkPredicate("schedule_assignments", requestedTenantId)),
                                                )
                                : [];

                const assignmentIds = assignments.map((a) => a.id);
                const breaks =
                        assignmentIds.length > 0
                                ? await db
                                                .select()
                                                .from(scheduleShiftBreaks)
                                                .where(and(inArray(scheduleShiftBreaks.assignmentId, assignmentIds), scheduleParkPredicate("schedule_shift_breaks", requestedTenantId)))
                                : [];

                // Duty blocks go with their assignment (ON DELETE cascade), so a
                // clear takes them; keep them here, keyed by their assignment's
                // row|date|person, so a restore can put them back (SCRUM-544).
                const assignmentKeyById = new Map(assignments.map((a) => [a.id, `${a.shiftRowId}|${a.shiftDate}|${a.employeeId}`]));
                const dutyBlockRows =
                        assignmentIds.length > 0
                                ? await db
                                                .select()
                                                .from(dutyBlocks)
                                                .where(and(inArray(dutyBlocks.assignmentId, assignmentIds), scheduleParkPredicate("duty_blocks", requestedTenantId)))
                                : [];
                const dutyBlockSnapshot = dutyBlockRows.map((d) => ({ ...d, assignmentKey: assignmentKeyById.get(d.assignmentId) }));

                // CHANGE_DAY_OFF entries: scope to employees assigned to this department's rows in this week
                const assignedEmployeeIds = [...new Set(
                        assignments.map((a) => a.employeeId).filter(Boolean) as string[],
                )];
                const timeOff =
                        assignedEmployeeIds.length > 0
                                ? await db
                                                .select()
                                                .from(employeeTimeOff)
                                                .where(
                                                        and(and(
                                                                eq(employeeTimeOff.branchId, branchId),
                                                                inArray(employeeTimeOff.employeeId, assignedEmployeeIds),
                                                                sql`${employeeTimeOff.startDate}::date >= ${weekStart}::date`,
                                                                sql`${employeeTimeOff.endDate}::date <= ${weekEnd}::date`,
                                                                eq(employeeTimeOff.type, "CHANGE_DAY_OFF"),
                                                        ), scheduleParkPredicate("employee_time_off", requestedTenantId)),
                                                )
                                : [];

                return {
                        shiftRows: deptRows,
                        assignments,
                        breaks,
                        dutyBlocks: dutyBlockSnapshot,
                        timeOff,
                        meta: { branchId, departmentId, weekStart, weekEnd },
                };
        }

        async logScheduleAudit(
                tenantId: string,
                action: string,
                opts: {
                        weekPlanId?: string;
                        branchId?: string;
                        departmentId?: string;
                        weekStartDate?: string;
                        description?: string;
                        performedBy?: string;
                        snapshotData?: any;
                        summaryData?: { shiftRows: number; assignments: number; breaks: number };
                        /** SCRUM-777 — what this one action changed (server/lib/scheduleChangeSet.ts). */
                        changeSet?: unknown;
                },
                executor: DbExecutor = db,
        ): Promise<void> {
                await executor.insert(scheduleAuditLog).values({
                        tenantId,
                        weekPlanId: opts.weekPlanId,
                        branchId: opts.branchId,
                        departmentId: opts.departmentId,
                        weekStartDate: opts.weekStartDate,
                        action,
                        description: opts.description,
                        performedBy: opts.performedBy,
                        snapshotData: opts.snapshotData,
                        summaryData: opts.summaryData as any,
                        changeSet: opts.changeSet,
                        // SCRUM-673 — a row written inside a view-as window names who was really there.
                        ...scheduleAuditViewAs(currentViewAs()),
                });
        }

        async restoreFromDeptWeekSnapshot(
                snapshotData: any, requestedTenantId?: string,
        ): Promise<{ restored: boolean; shiftRows: number; assignments: number; breaks: number }> {
                if (requestedTenantId !== undefined) await assertScheduleSnapshotScope(snapshotData, requestedTenantId);
                return await db.transaction(async (tx) => {
                if (!snapshotData?.meta) throw new Error("Invalid scoped snapshot data");

                const { assignments, breaks, timeOff, meta } = snapshotData;
                const { branchId, departmentId, weekStart, weekEnd } = meta;

                const toDate = (v: any): Date | undefined => {
                        if (!v) return undefined;
                        if (v instanceof Date) return v;
                        const d = new Date(v);
                        return isNaN(d.getTime()) ? undefined : d;
                };

                // Get all shift rows for this branch+department active in the week range (same scope used when clearing)
                const deptRows = await tx
                        .select({ id: scheduleShiftRows.id })
                        .from(scheduleShiftRows)
                        .where(
                                and(and(
                                        eq(scheduleShiftRows.branchId, branchId),
                                        eq(scheduleShiftRows.departmentId, departmentId),
                                        or(
                                                isNull(scheduleShiftRows.activeFromDate),
                                                sql`${scheduleShiftRows.activeFromDate} <= ${weekEnd}::date`,
                                        ),
                                        or(
                                                isNull(scheduleShiftRows.activeUntilDate),
                                                sql`${scheduleShiftRows.activeUntilDate} >= ${weekStart}::date`,
                                        ),
                                ), scheduleParkPredicate("schedule_shift_rows", requestedTenantId)),
                        );
                const deptRowIds = deptRows.map((r) => r.id);

                // Delete existing assignments (and their breaks) scoped to these dept rows + date range
                if (deptRowIds.length > 0) {
                        const existingAssignments = await tx
                                .select({ id: scheduleAssignments.id })
                                .from(scheduleAssignments)
                                .where(
                                        and(and(
                                                inArray(scheduleAssignments.shiftRowId, deptRowIds),
                                                gte(scheduleAssignments.shiftDate, weekStart),
                                                lte(scheduleAssignments.shiftDate, weekEnd),
                                        ), scheduleParkPredicate("schedule_assignments", requestedTenantId)),
                                );
                        const existingIds = existingAssignments.map((a) => a.id);
                        await assertScheduleDeleteScope("schedule_assignments", existingIds, requestedTenantId, tx);
                        if (existingIds.length > 0) {
                                await tx
                                        .delete(scheduleShiftBreaks)
                                        .where(and(inArray(scheduleShiftBreaks.assignmentId, existingIds), scheduleParkPredicate("schedule_shift_breaks", requestedTenantId)));
                        }
                        await tx
                                .delete(scheduleAssignments)
                                .where(
                                        and(and(
                                                inArray(scheduleAssignments.shiftRowId, deptRowIds),
                                                gte(scheduleAssignments.shiftDate, weekStart),
                                                lte(scheduleAssignments.shiftDate, weekEnd),
                                        ), scheduleParkPredicate("schedule_assignments", requestedTenantId)),
                                );
                }

                // Delete existing time-off in scope (employees who were in the snapshot)
                const snapshotEmployeeIds = [...new Set(
                        (assignments || []).map((a: any) => a.employeeId).filter(Boolean) as string[],
                )];
                if (snapshotEmployeeIds.length > 0) {
                        await tx
                                .delete(employeeTimeOff)
                                .where(
                                        and(and(
                                                eq(employeeTimeOff.branchId, branchId),
                                                inArray(employeeTimeOff.employeeId, snapshotEmployeeIds),
                                                sql`${employeeTimeOff.startDate}::date >= ${weekStart}::date`,
                                                sql`${employeeTimeOff.endDate}::date <= ${weekEnd}::date`,
                                                eq(employeeTimeOff.type, "CHANGE_DAY_OFF"),
                                        ), scheduleParkPredicate("employee_time_off", requestedTenantId)),
                                );
                }

                // Restore assignments — drop old IDs to let DB generate new ones (avoids duplicate PK)
                for (const assignment of assignments || []) {
                        const { id: _id, ...aCopy } = assignment;
                        if (aCopy.assignedAt) aCopy.assignedAt = toDate(aCopy.assignedAt);
                        await tx.insert(scheduleAssignments).values(scheduleOwnedValues(aCopy, requestedTenantId));
                }

                // Re-fetch newly inserted assignments to remap break assignmentIds
                const newAssignments = deptRowIds.length > 0
                        ? await tx
                                .select()
                                .from(scheduleAssignments)
                                .where(
                                        and(and(
                                                inArray(scheduleAssignments.shiftRowId, deptRowIds),
                                                gte(scheduleAssignments.shiftDate, weekStart),
                                                lte(scheduleAssignments.shiftDate, weekEnd),
                                        ), scheduleParkPredicate("schedule_assignments", requestedTenantId)),
                                )
                        : [];

                // Map (shiftRowId|shiftDate|employeeId) -> new assignment id
                const newAssignmentMap = new Map<string, string>();
                for (const a of newAssignments) {
                        const key = `${a.shiftRowId}|${a.shiftDate}|${a.employeeId}`;
                        newAssignmentMap.set(key, a.id);
                }

                let restoredBreaks = 0;
                for (const brk of breaks || []) {
                        const key = `${brk.shiftRowId}|${brk.shiftDate}|${brk.employeeId}`;
                        const newAssignmentId = newAssignmentMap.get(key);
                        if (!newAssignmentId) continue;
                        const { id: _id, createdAt: _c, updatedAt: _u, ...brkCopy } = brk;
                        await tx.insert(scheduleShiftBreaks).values(scheduleOwnedValues({ ...brkCopy, assignmentId: newAssignmentId }, requestedTenantId));
                        restoredBreaks++;
                }

                // Restore duty blocks onto the recreated assignments (snapshots
                // taken before SCRUM-544 carry none). A block whose duty type has
                // since been deleted is left out, as the delete would have taken it.
                for (const block of (snapshotData.dutyBlocks || []) as any[]) {
                        const newAssignmentId = block.assignmentKey ? newAssignmentMap.get(block.assignmentKey) : undefined;
                        if (!newAssignmentId) continue;
                        if (block.dutyTypeId) {
                                const [type] = await tx.select({ id: dutyTypes.id }).from(dutyTypes)
                                        .where(and(eq(dutyTypes.id, block.dutyTypeId), scheduleParkPredicate("duty_types", requestedTenantId)));
                                if (!type) continue;
                        }
                        const { id: _id, createdAt: _c, updatedAt: _u, assignmentKey: _k, ...blockCopy } = block;
                        await tx.insert(dutyBlocks).values(scheduleOwnedValues({
                                ...blockCopy,
                                branchId,
                                employeeId: String(block.assignmentKey).split("|")[2],
                                assignmentId: newAssignmentId,
                        }, requestedTenantId));
                }

                // Restore time-off entries
                for (const to of timeOff || []) {
                        const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = to;
                        const toCopy: any = { ...rest };
                        // startDate and endDate are timestamp columns — must be Date objects, not JSON strings
                        if (toCopy.startDate) toCopy.startDate = toDate(toCopy.startDate);
                        if (toCopy.endDate) toCopy.endDate = toDate(toCopy.endDate);
                        await tx.insert(employeeTimeOff).values(scheduleOwnedValues(toCopy, requestedTenantId));
                }

                return {
                        restored: true,
                        // A department restore never touches the shift rows (a
                        // clear never removes them), so it reports none restored.
                        shiftRows: 0,
                        assignments: (assignments || []).length,
                        breaks: restoredBreaks,
                };
                });
        }

        async restoreWeekPlanFromSnapshot(
                snapshotData: any,
                _userId?: string, requestedTenantId?: string,
        ): Promise<{ restored: boolean; shiftRows: number; assignments: number; breaks: number }> {
                if (requestedTenantId !== undefined) await assertScheduleSnapshotScope(snapshotData, requestedTenantId);
                // If this is a scoped dept/week snapshot (from new clear_week), use the scoped restore
                if (snapshotData?.meta) {
                        return this.restoreFromDeptWeekSnapshot(snapshotData, requestedTenantId);
                }

                return await db.transaction(async (tx) => {
                if (!snapshotData?.weekPlan) throw new Error("Invalid snapshot data");

                const { weekPlan, shiftRows, assignments, rowRoles, breaks } = snapshotData;
                await assertScheduleDeleteScope("schedule_shift_rows", shiftRows.map((row: ScheduleShiftRow) => row.id), requestedTenantId, tx);

                const toDate = (v: any): Date | undefined => {
                        if (!v) return undefined;
                        if (v instanceof Date) return v;
                        const d = new Date(v);
                        return isNaN(d.getTime()) ? undefined : d;
                };

                const [existingPlan] = await tx
                        .select()
                        .from(scheduleWeekPlans)
                        .where(and(eq(scheduleWeekPlans.id, weekPlan.id), scheduleParkPredicate("schedule_week_plans", requestedTenantId)));

                if (!existingPlan) {
                        const wpCopy = { ...weekPlan };
                        if (wpCopy.createdAt) wpCopy.createdAt = toDate(wpCopy.createdAt);
                        if (wpCopy.updatedAt) wpCopy.updatedAt = toDate(wpCopy.updatedAt);
                        await tx.insert(scheduleWeekPlans).values(scheduleOwnedValues(wpCopy, requestedTenantId));
                }

                // The snapshot holds ONE week: the branch's rows active that
                // week, and only that week's assignments and breaks. A shift row
                // spans many weeks, so the restore never deletes rows (their
                // other weeks' assignments, breaks and duty blocks would go
                // with them by cascade); it puts each row back as it was, and
                // replaces assignments only on the snapshot's own dates.
                const weekStart =
                        typeof weekPlan.weekStartDate === "string"
                                ? weekPlan.weekStartDate.slice(0, 10)
                                : new Date(weekPlan.weekStartDate).toISOString().split("T")[0];
                const weekEndDate = new Date(`${weekStart}T00:00:00Z`);
                weekEndDate.setUTCDate(weekEndDate.getUTCDate() + 6);
                const weekEnd = weekEndDate.toISOString().split("T")[0];
                const snapshotRowIds: string[] = shiftRows.map((r: any) => r.id);
                const existingRowIds = new Set<string>();
                if (snapshotRowIds.length > 0) {
                        const weekAssignments = await tx
                                .select({ id: scheduleAssignments.id })
                                .from(scheduleAssignments)
                                .where(and(
                                        inArray(scheduleAssignments.shiftRowId, snapshotRowIds),
                                        gte(scheduleAssignments.shiftDate, weekStart),
                                        lte(scheduleAssignments.shiftDate, weekEnd),
                                        scheduleParkPredicate("schedule_assignments", requestedTenantId),
                                ));
                        const weekAssignmentIds = weekAssignments.map((a) => a.id);
                        if (weekAssignmentIds.length > 0) {
                                await tx
                                        .delete(scheduleShiftBreaks)
                                        .where(and(inArray(scheduleShiftBreaks.assignmentId, weekAssignmentIds), scheduleParkPredicate("schedule_shift_breaks", requestedTenantId)));
                                await tx
                                        .delete(scheduleAssignments)
                                        .where(and(inArray(scheduleAssignments.id, weekAssignmentIds), scheduleParkPredicate("schedule_assignments", requestedTenantId)));
                        }
                        await tx
                                .delete(scheduleShiftRowRoles)
                                .where(and(inArray(scheduleShiftRowRoles.shiftRowId, snapshotRowIds), scheduleParkPredicate("schedule_shift_row_roles", requestedTenantId)));
                        const present = await tx
                                .select({ id: scheduleShiftRows.id })
                                .from(scheduleShiftRows)
                                .where(and(inArray(scheduleShiftRows.id, snapshotRowIds), scheduleParkPredicate("schedule_shift_rows", requestedTenantId)));
                        for (const row of present) existingRowIds.add(row.id);
                }

                for (const row of shiftRows) {
                        const rowCopy = { ...row };
                        if (rowCopy.createdAt)
                                rowCopy.createdAt = toDate(rowCopy.createdAt);
                        if (rowCopy.updatedAt)
                                rowCopy.updatedAt = toDate(rowCopy.updatedAt);
                        if (existingRowIds.has(row.id)) {
                                const { id: rowId, ...rowFields } = scheduleOwnedValues(rowCopy, requestedTenantId);
                                await tx
                                        .update(scheduleShiftRows)
                                        .set(rowFields)
                                        .where(and(eq(scheduleShiftRows.id, rowId), scheduleParkPredicate("schedule_shift_rows", requestedTenantId)));
                        } else {
                                await tx.insert(scheduleShiftRows).values(scheduleOwnedValues(rowCopy, requestedTenantId));
                        }
                }

                for (const role of rowRoles || []) {
                        await tx.insert(scheduleShiftRowRoles).values(scheduleOwnedValues(role, requestedTenantId));
                }

                for (const assignment of assignments || []) {
                        const aCopy = { ...assignment };
                        if (aCopy.assignedAt) aCopy.assignedAt = toDate(aCopy.assignedAt);
                        await tx.insert(scheduleAssignments).values(scheduleOwnedValues(aCopy, requestedTenantId));
                }

                // Restore breaks if present in snapshot
                for (const brk of breaks || []) {
                        const { id: _id, createdAt: _c, updatedAt: _u, ...brkCopy } = brk;
                        await tx.insert(scheduleShiftBreaks).values(scheduleOwnedValues(brkCopy, requestedTenantId));
                }

                return {
                        restored: true,
                        shiftRows: shiftRows.length,
                        assignments: assignments?.length ?? 0,
                        breaks: breaks?.length ?? 0,
                };
                });
        }

        async deleteWeekPlan(id: string, requestedTenantId?: string): Promise<void> {
                await assertScheduleDeleteScope("schedule_week_plans", [id], requestedTenantId);
                await db.delete(scheduleWeekPlans).where(and(eq(scheduleWeekPlans.id, id), scheduleParkPredicate("schedule_week_plans", requestedTenantId)));
        }

        async getWeekPlanById(id: string, requestedTenantId?: string): Promise<ScheduleWeekPlan | undefined> {
                const [plan] = await db
                        .select()
                        .from(scheduleWeekPlans)
                        .where(and(eq(scheduleWeekPlans.id, id), scheduleParkPredicate("schedule_week_plans", requestedTenantId)));
                return plan || undefined;
        }

        async deleteTimeOffByBranchAndDateRange(
                branchId: string,
                startDate: Date,
                endDate: Date,
                type?: string, requestedTenantId?: string,
        ): Promise<EmployeeTimeOff[]> {
                const startStr = startDate.toISOString().split("T")[0];
                const endStr = endDate.toISOString().split("T")[0];

                const conditions = [
                        eq(employeeTimeOff.branchId, branchId),
                        sql`${employeeTimeOff.startDate}::date >= ${startStr}::date`,
                        sql`${employeeTimeOff.endDate}::date <= ${endStr}::date`,
                ];

                if (type) {
                        conditions.push(eq(employeeTimeOff.type, type));
                }

                // The rows it removed, for the caller's change set (SCRUM-777).
                return db.delete(employeeTimeOff).where(and(and(...conditions), scheduleParkPredicate("employee_time_off", requestedTenantId))).returning();
        }

        async getShiftRow(
                id: string, requestedTenantId?: string,
        ): Promise<ScheduleShiftRowWithDetails | undefined> {
                const [row] = await db
                        .select()
                        .from(scheduleShiftRows)
                        .where(and(eq(scheduleShiftRows.id, id), scheduleParkPredicate("schedule_shift_rows", requestedTenantId)));
                if (!row) return undefined;

                const [dept] = await db
                        .select()
                        .from(departments)
                        .where(and(eq(departments.id, row.departmentId), scheduleParkPredicate("departments", requestedTenantId)));

                const rolesData = await db
                        .select({
                                id: scheduleShiftRowRoles.id,
                                shiftRowId: scheduleShiftRowRoles.shiftRowId,
                                roleId: scheduleShiftRowRoles.roleId,
                                role: roles,
                        })
                        .from(scheduleShiftRowRoles)
                        .leftJoin(roles, and(eq(scheduleShiftRowRoles.roleId, roles.id), scheduleParkPredicate("roles", requestedTenantId)))
                        .where(and(eq(scheduleShiftRowRoles.shiftRowId, id), scheduleParkPredicate("schedule_shift_row_roles", requestedTenantId)));

                const assignmentsData = await db
                        .select({
                                id: scheduleAssignments.id,
                                weekPlanId: scheduleAssignments.weekPlanId,
                                shiftRowId: scheduleAssignments.shiftRowId,
                                shiftDate: scheduleAssignments.shiftDate,
                                employeeId: scheduleAssignments.employeeId,
                                casualWorkerId: scheduleAssignments.casualWorkerId,
                                assigneeType: scheduleAssignments.assigneeType,
                                assignedAt: scheduleAssignments.assignedAt,
                                assignedBy: scheduleAssignments.assignedBy,
                                employee: employees,
                        })
                        .from(scheduleAssignments)
                        .leftJoin(
                                employees,
                                and(eq(scheduleAssignments.employeeId, employees.id), scheduleParkPredicate("employees", requestedTenantId)),
                        )
                        .where(and(eq(scheduleAssignments.shiftRowId, id), scheduleParkPredicate("schedule_assignments", requestedTenantId)));

                return {
                        ...row,
                        department: dept,
                        roles: rolesData.map((r) => ({
                                id: r.id,
                                shiftRowId: r.shiftRowId,
                                roleId: r.roleId,
                                role: r.role || undefined,
                        })),
                        assignments: assignmentsData.map((a) => ({
                                id: a.id,
                                weekPlanId: a.weekPlanId,
                                shiftRowId: a.shiftRowId,
                                shiftDate: a.shiftDate,
                                employeeId: a.employeeId,
                                casualWorkerId: a.casualWorkerId,
                                assigneeType: a.assigneeType,
                                assignedAt: a.assignedAt,
                                assignedBy: a.assignedBy,
                                employee: a.employee || undefined,
                        })),
                };
        }

        async createShiftRow(
                shiftRow: InsertScheduleShiftRow,
                roleIds?: string[], requestedTenantId?: string,
        ): Promise<ScheduleShiftRow> {
                if (requestedTenantId !== undefined) await assertScheduleWriteScope({ ...shiftRow, roleIds }, requestedTenantId);
                // Auto-assign colorIndex if not provided - find max colorIndex in the branch and add 1
                let colorIndex = shiftRow.colorIndex;
                if (colorIndex == null && shiftRow.branchId) {
                        const existingRows = await db
                                .select({ colorIndex: scheduleShiftRows.colorIndex })
                                .from(scheduleShiftRows)
                                .where(and(eq(scheduleShiftRows.branchId, shiftRow.branchId), scheduleParkPredicate("schedule_shift_rows", requestedTenantId)));

                        const maxColorIndex = existingRows.reduce((max, row) => {
                                const idx = row.colorIndex ?? -1;
                                return idx > max ? idx : max;
                        }, -1);

                        colorIndex = maxColorIndex + 1;
                }

                // Set activeFromDate to today if not provided
                const activeFromDate =
                        shiftRow.activeFromDate || new Date().toISOString().split("T")[0];

                const [row] = await db
                        .insert(scheduleShiftRows)
                        .values(scheduleOwnedValues({ ...shiftRow, colorIndex, activeFromDate }, requestedTenantId))
                        .returning();

                if (roleIds && roleIds.length > 0) {
                        await db
                                .insert(scheduleShiftRowRoles)
                                .values(
                                        scheduleOwnedValues(roleIds.map((roleId) => ({
                                                shiftRowId: row.id,
                                                roleId,
                                                tenantId: shiftRow.tenantId,
                                        })), requestedTenantId),
                                );
                }

                return row;
        }

        async updateShiftRow(
                id: string,
                shiftRow: Partial<InsertScheduleShiftRow>,
                roleIds?: string[], requestedTenantId?: string,
        ): Promise<ScheduleShiftRow> {
                if (requestedTenantId !== undefined) await assertScheduleWriteScope({ ...shiftRow, roleIds }, requestedTenantId);
                const [row] = await db
                        .update(scheduleShiftRows)
                        .set(scheduleOwnedValues({ ...shiftRow, updatedAt: new Date() }, requestedTenantId))
                        .where(and(eq(scheduleShiftRows.id, id), scheduleParkPredicate("schedule_shift_rows", requestedTenantId)))
                        .returning();
                if (requestedTenantId !== undefined && !row) throw new ScheduleScopeError();

                if (roleIds !== undefined) {
                        await db
                                .delete(scheduleShiftRowRoles)
                                .where(and(eq(scheduleShiftRowRoles.shiftRowId, id), scheduleParkPredicate("schedule_shift_row_roles", requestedTenantId)));
                        if (roleIds.length > 0) {
                                await db
                                        .insert(scheduleShiftRowRoles)
                                        .values(
                                                scheduleOwnedValues(roleIds.map((roleId) => ({
                                                        shiftRowId: id,
                                                        roleId,
                                                        tenantId: row.tenantId,
                                                })), requestedTenantId),
                                        );
                        }
                }

                return row;
        }

        async deleteShiftRow(id: string, requestedTenantId?: string): Promise<void> {
                // Soft-delete: end the row before the current week so it is excluded
                // from the current week immediately. The visibility filter is
                // activeUntilDate >= weekStart (Monday), so yesterday — what this
                // used to set — still showed the row for the rest of the week on
                // any day but Monday (SCRUM-536). The day before this week's
                // Monday is what the filter needs.
                await db
                        .update(scheduleShiftRows)
                        .set(scheduleOwnedValues({ activeUntilDate: retiredShiftEndDate(), updatedAt: new Date() }, requestedTenantId))
                        .where(and(eq(scheduleShiftRows.id, id), scheduleParkPredicate("schedule_shift_rows", requestedTenantId)));
        }

        async getShiftRowsByDepartment(
                departmentId: string, requestedTenantId?: string,
        ): Promise<ScheduleShiftRow[]> {
                return await db
                        .select()
                        .from(scheduleShiftRows)
                        .where(and(eq(scheduleShiftRows.departmentId, departmentId), scheduleParkPredicate("schedule_shift_rows", requestedTenantId)))
                        .orderBy(scheduleShiftRows.rowOrder);
        }

        async getShiftGroupsByBranch(branchId: string, requestedTenantId?: string): Promise<ShiftGroup[]> {
                return await db
                        .select()
                        .from(shiftGroups)
                        .where(
                                and(and(
                                        eq(shiftGroups.branchId, branchId),
                                        eq(shiftGroups.isActive, true),
                                ), scheduleParkPredicate("shift_groups", requestedTenantId)),
                        )
                        .orderBy(shiftGroups.sortOrder);
        }

        async getShiftGroup(id: string, requestedTenantId?: string): Promise<ShiftGroup | undefined> {
                const [group] = await db
                        .select()
                        .from(shiftGroups)
                        .where(and(eq(shiftGroups.id, id), scheduleParkPredicate("shift_groups", requestedTenantId)));
                return group || undefined;
        }

        async createShiftGroup(group: InsertShiftGroup, requestedTenantId?: string): Promise<ShiftGroup> {
                if (requestedTenantId !== undefined) await assertScheduleWriteScope(group, requestedTenantId);
                const [created] = await db
                        .insert(shiftGroups)
                        .values(scheduleOwnedValues(group, requestedTenantId))
                        .returning();
                return created;
        }

        async updateShiftGroup(
                id: string,
                updates: Partial<InsertShiftGroup>, requestedTenantId?: string,
        ): Promise<ShiftGroup> {
                if (requestedTenantId !== undefined) await assertScheduleWriteScope(updates, requestedTenantId);
                const [updated] = await db
                        .update(shiftGroups)
                        .set(scheduleOwnedValues({ ...updates, updatedAt: new Date() }, requestedTenantId))
                        .where(and(eq(shiftGroups.id, id), scheduleParkPredicate("shift_groups", requestedTenantId)))
                        .returning();
                return updated;
        }

        async deleteShiftGroup(id: string, requestedTenantId?: string): Promise<void> {
                await db
                        .update(shiftGroups)
                        .set(scheduleOwnedValues({ isActive: false, updatedAt: new Date() }, requestedTenantId))
                        .where(and(eq(shiftGroups.id, id), scheduleParkPredicate("shift_groups", requestedTenantId)));
        }

        async getShiftRowsByGroup(
                shiftGroupId: string, requestedTenantId?: string,
        ): Promise<ScheduleShiftRow[]> {
                return await db
                        .select()
                        .from(scheduleShiftRows)
                        .where(and(eq(scheduleShiftRows.shiftGroupId, shiftGroupId), scheduleParkPredicate("schedule_shift_rows", requestedTenantId)))
                        .orderBy(scheduleShiftRows.sortOrderWithinGroup);
        }

        // Duty Types & Duty Blocks
        async getDutyTypes(tenantId: string): Promise<DutyType[]> {
                return await db
                        .select()
                        .from(dutyTypes)
                        .where(eq(dutyTypes.tenantId, tenantId))
                        .orderBy(dutyTypes.name);
        }

        async getDutyType(id: string, requestedTenantId?: string): Promise<DutyType | undefined> {
                const [dt] = await db
                        .select()
                        .from(dutyTypes)
                        .where(and(eq(dutyTypes.id, id), scheduleParkPredicate("duty_types", requestedTenantId)));
                return dt || undefined;
        }

        async createDutyType(dutyType: InsertDutyType, requestedTenantId?: string): Promise<DutyType> {
                if (requestedTenantId !== undefined) await assertScheduleWriteScope(dutyType, requestedTenantId);
                const [created] = await db
                        .insert(dutyTypes)
                        .values(scheduleOwnedValues(dutyType, requestedTenantId))
                        .returning();
                return created;
        }

        async updateDutyType(
                id: string,
                updates: Partial<InsertDutyType>, requestedTenantId?: string,
        ): Promise<DutyType> {
                if (requestedTenantId !== undefined) await assertScheduleWriteScope(updates, requestedTenantId);
                const [updated] = await db
                        .update(dutyTypes)
                        .set(scheduleOwnedValues({ ...updates, updatedAt: new Date() }, requestedTenantId))
                        .where(and(eq(dutyTypes.id, id), scheduleParkPredicate("duty_types", requestedTenantId)))
                        .returning();
                return updated;
        }

        async deleteDutyType(id: string, requestedTenantId?: string): Promise<void> {
                await db
                        .update(dutyTypes)
                        .set(scheduleOwnedValues({ isActive: false, updatedAt: new Date() }, requestedTenantId))
                        .where(and(eq(dutyTypes.id, id), scheduleParkPredicate("duty_types", requestedTenantId)));
        }

        async getDutyBlocks(options: {
                branchId: string;
                date: string;
                employeeId?: string;
        }, requestedTenantId?: string): Promise<DutyBlock[]> {
                const conditions = [
                        eq(dutyBlocks.branchId, options.branchId),
                        eq(dutyBlocks.date, options.date),
                ];
                if (options.employeeId) {
                        conditions.push(eq(dutyBlocks.employeeId, options.employeeId));
                }
                return await db
                        .select()
                        .from(dutyBlocks)
                        .where(and(and(...conditions), scheduleParkPredicate("duty_blocks", requestedTenantId)))
                        .orderBy(dutyBlocks.startTime);
        }

        async getDutyBlocksByDateRange(options: {
                branchId: string;
                startDate: string;
                endDate: string;
        }, requestedTenantId?: string): Promise<DutyBlock[]> {
                return await db
                        .select()
                        .from(dutyBlocks)
                        .where(
                                and(and(
                                        eq(dutyBlocks.branchId, options.branchId),
                                        gte(dutyBlocks.date, options.startDate),
                                        lte(dutyBlocks.date, options.endDate),
                                ), scheduleParkPredicate("duty_blocks", requestedTenantId)),
                        )
                        .orderBy(dutyBlocks.date, dutyBlocks.startTime);
        }

        async getDutyBlock(id: string, requestedTenantId?: string): Promise<DutyBlock | undefined> {
                const [block] = await db
                        .select()
                        .from(dutyBlocks)
                        .where(and(eq(dutyBlocks.id, id), scheduleParkPredicate("duty_blocks", requestedTenantId)));
                return block || undefined;
        }

        async createDutyBlock(dutyBlock: InsertDutyBlock, requestedTenantId?: string): Promise<DutyBlock> {
                if (requestedTenantId !== undefined) await assertScheduleWriteScope(dutyBlock, requestedTenantId);
                const [created] = await db
                        .insert(dutyBlocks)
                        .values(scheduleOwnedValues(dutyBlock, requestedTenantId))
                        .returning();
                return created;
        }

        async updateDutyBlock(
                id: string,
                updates: Partial<InsertDutyBlock>, requestedTenantId?: string,
        ): Promise<DutyBlock> {
                if (requestedTenantId !== undefined) await assertScheduleWriteScope(updates, requestedTenantId);
                const [updated] = await db
                        .update(dutyBlocks)
                        .set(scheduleOwnedValues({ ...updates, updatedAt: new Date() }, requestedTenantId))
                        .where(and(eq(dutyBlocks.id, id), scheduleParkPredicate("duty_blocks", requestedTenantId)))
                        .returning();
                return updated;
        }

        async deleteDutyBlock(id: string, requestedTenantId?: string): Promise<void> {
                await db.delete(dutyBlocks).where(and(eq(dutyBlocks.id, id), scheduleParkPredicate("duty_blocks", requestedTenantId)));
        }

        async getAssignmentsForDate(
                branchId: string,
                date: string, requestedTenantId?: string,
        ): Promise<ScheduleAssignment[]> {
                const assignments = await db
                        .select()
                        .from(scheduleAssignments)
                        .innerJoin(
                                scheduleShiftRows,
                                and(eq(scheduleAssignments.shiftRowId, scheduleShiftRows.id), scheduleParkPredicate("schedule_shift_rows", requestedTenantId)),
                        )
                        .where(
                                and(and(
                                        eq(scheduleShiftRows.branchId, branchId),
                                        eq(scheduleAssignments.shiftDate, date),
                                ), scheduleParkPredicate("schedule_assignments", requestedTenantId)),
                        );

                return assignments.map((a) => a.schedule_assignments);
        }

        async createAssignment(
                assignment: InsertScheduleAssignment, requestedTenantId?: string,
        ): Promise<ScheduleAssignment> {
                if (requestedTenantId !== undefined) await assertScheduleWriteScope(assignment, requestedTenantId);
                const [result] = await db
                        .insert(scheduleAssignments)
                        .values(scheduleOwnedValues(assignment, requestedTenantId))
                        .returning();
                return result;
        }

        async getAssignment(id: string, requestedTenantId?: string): Promise<ScheduleAssignment | undefined> {
                const [assignment] = await db
                        .select()
                        .from(scheduleAssignments)
                        .where(and(eq(scheduleAssignments.id, id), scheduleParkPredicate("schedule_assignments", requestedTenantId)))
                        .limit(1);
                return assignment;
        }

        async updateAssignment(
                id: string,
                updates: Partial<InsertScheduleAssignment>, requestedTenantId?: string,
        ): Promise<ScheduleAssignment> {
                if (requestedTenantId !== undefined) await assertScheduleWriteScope(updates, requestedTenantId);
                const [assignment] = await db
                        .update(scheduleAssignments)
                        .set(scheduleOwnedValues(updates, requestedTenantId))
                        .where(and(eq(scheduleAssignments.id, id), scheduleParkPredicate("schedule_assignments", requestedTenantId)))
                        .returning();
                return assignment;
        }

        async deleteAssignment(id: string, requestedTenantId?: string): Promise<void> {
                await assertScheduleDeleteScope("schedule_assignments", [id], requestedTenantId);
                await db
                        .delete(scheduleAssignments)
                        .where(and(eq(scheduleAssignments.id, id), scheduleParkPredicate("schedule_assignments", requestedTenantId)));
        }

        async deleteAssignmentsByShiftRowAndDate(
                shiftRowId: string,
                date: string,
                employeeId?: string, requestedTenantId?: string,
        ): Promise<void> {
                const conditions = [
                        eq(scheduleAssignments.shiftRowId, shiftRowId),
                        eq(scheduleAssignments.shiftDate, date),
                ];
                if (employeeId) {
                        conditions.push(eq(scheduleAssignments.employeeId, employeeId));
                }
                const affected = await db.select({ id: scheduleAssignments.id }).from(scheduleAssignments)
                        .where(and(...conditions, scheduleParkPredicate("schedule_assignments", requestedTenantId)));
                await assertScheduleDeleteScope("schedule_assignments", affected.map((row) => row.id), requestedTenantId);
                await db.delete(scheduleAssignments).where(and(and(...conditions), scheduleParkPredicate("schedule_assignments", requestedTenantId)));
        }

        async deleteAssignmentsByEmployeeAndDateRange(
                employeeId: string,
                startDate: string,
                endDate: string,
                executor: DbExecutor = db, requestedTenantId?: string,
                // SCRUM-1038 — `keepSingleShifts`: the shifts a former employee
                // was invited to are not the ending employment's, so a door that
                // clears that employment's later shifts leaves them, as the 03:00
                // batch does (`processEmploymentStateTransitions`).
                options?: { keepSingleShifts?: boolean },
        ): Promise<ScheduleAssignment[]> {
                const notSingleShift = options?.keepSingleShifts
                        ? sql`not exists (select 1 from single_shift_invitations i
                                           where i.assignment_id = ${scheduleAssignments.id})`
                        : undefined;
                // First get the assignments that will be deleted (to return them for attention items)
                const affected = await executor
                        .select()
                        .from(scheduleAssignments)
                        .where(
                                and(and(
                                        eq(scheduleAssignments.employeeId, employeeId),
                                        gte(scheduleAssignments.shiftDate, startDate),
                                        lte(scheduleAssignments.shiftDate, endDate),
                                        notSingleShift,
                                ), scheduleParkPredicate("schedule_assignments", requestedTenantId)),
                        );

                await assertScheduleDeleteScope("schedule_assignments", affected.map((row) => row.id), requestedTenantId, executor);

                // Delete them
                if (affected.length > 0) {
                        await executor
                                .delete(scheduleAssignments)
                                .where(
                                        and(and(
                                                eq(scheduleAssignments.employeeId, employeeId),
                                                gte(scheduleAssignments.shiftDate, startDate),
                                                lte(scheduleAssignments.shiftDate, endDate),
                                                notSingleShift,
                                        ), scheduleParkPredicate("schedule_assignments", requestedTenantId)),
                                );
                }

                return affected;
        }

        async getEligibleEmployeesForShiftRow(
                shiftRowId: string,
                date: string, requestedTenantId?: string,
        ): Promise<Employee[]> {
                const [shiftRow] = await db
                        .select()
                        .from(scheduleShiftRows)
                        .where(and(
                                eq(scheduleShiftRows.id, shiftRowId),
                                shiftRowEffectiveOn(date),
                                scheduleParkPredicate("schedule_shift_rows", requestedTenantId),
                        ));

                if (!shiftRow) return [];

                const requiredRoles = await db
                        .select({ roleId: scheduleShiftRowRoles.roleId })
                        .from(scheduleShiftRowRoles)
                        .where(and(eq(scheduleShiftRowRoles.shiftRowId, shiftRowId), scheduleParkPredicate("schedule_shift_row_roles", requestedTenantId)));

                // Get employees currently in this branch who are active (signed contract) and whose start date is on/before the shift date
                // Include both ACTIVE employees and LEAVING employees (those who have resigned but last working day hasn't passed)
                // Filter by department: only show employees from the shift row's department
                const eligibleQuery = db
                        .select()
                        .from(employees)
                        .where(
                                and(and(
                                        eq(employees.branchId, shiftRow.branchId),
                                        eq(employees.status, "active"),
                                        or(
                                                eq(employees.employmentState, "ACTIVE"),
                                                and(
                                                        eq(employees.employmentState, "LEAVING"),
                                                        or(
                                                                isNull(employees.lastWorkingDay),
                                                                gte(employees.lastWorkingDay, new Date(date)),
                                                        ),
                                                ),
                                        ),
                                        or(
                                                isNull(employees.startDate),
                                                lte(employees.startDate, new Date(date)),
                                        ),
                                ), scheduleParkPredicate("employees", requestedTenantId)),
                        );

                let eligibleEmployees = await eligibleQuery;

                // Also include employees who were transferred FROM this branch but where the shift date
                // is BEFORE the effective date (they should still be assignable until transfer takes effect)
                const transferredFromBranch = await db
                        .select()
                        .from(employeeChanges)
                        .where(
                                and(and(
                                        eq(employeeChanges.changeType, "branch_transfer"),
                                        eq(employeeChanges.oldBranchId, shiftRow.branchId),
                                        sql`${employeeChanges.effectiveDate}::date > ${date}::date`, // effectiveDate > shiftDate means transfer hasn't taken effect yet
                                ), scheduleParkPredicate("employee_changes", requestedTenantId)),
                        );

                if (transferredFromBranch.length > 0) {
                        const transferredEmployeeIds = transferredFromBranch.map(
                                (t) => t.employeeId,
                        );
                        const transferredEmployees = await db
                                .select()
                                .from(employees)
                                .where(
                                        and(and(
                                                inArray(employees.id, transferredEmployeeIds),
                                                eq(employees.status, "active"),
                                                or(
                                                        eq(employees.employmentState, "ACTIVE"),
                                                        and(
                                                                eq(employees.employmentState, "LEAVING"),
                                                                or(
                                                                        isNull(employees.lastWorkingDay),
                                                                        gte(
                                                                                employees.lastWorkingDay,
                                                                                new Date(date),
                                                                        ),
                                                                ),
                                                        ),
                                                ),
                                                or(
                                                        isNull(employees.startDate),
                                                        lte(employees.startDate, new Date(date)),
                                                ),
                                        ), scheduleParkPredicate("employees", requestedTenantId)),
                                );

                        // Add them to eligible list if not already there
                        const existingIds = new Set(eligibleEmployees.map((e) => e.id));
                        for (const emp of transferredEmployees) {
                                if (!existingIds.has(emp.id)) {
                                        eligibleEmployees.push(emp);
                                }
                        }
                }

                // SCRUM-794: a profile with an Onboard Again employment planned in
                // this branch is eligible from that employment's start date, in
                // its department, whatever its current employment's state (it may
                // still be working out its last days elsewhere, or have left).
                const plannedHere = await db
                        .select({ employee: employees })
                        .from(employeeEngagements)
                        .innerJoin(employees, eq(employees.id, employeeEngagements.employeeId))
                        .where(
                                and(and(
                                        eq(employeeEngagements.status, "planned"),
                                        eq(employeeEngagements.branchId, shiftRow.branchId),
                                        lte(employeeEngagements.startDate, date),
                                ), scheduleParkPredicate("employees", requestedTenantId)),
                        );
                {
                        const existingIds = new Set(eligibleEmployees.map((e) => e.id));
                        for (const { employee: emp } of plannedHere) {
                                if (!existingIds.has(emp.id)) eligibleEmployees.push(emp);
                        }
                }
                const plannedOf = await this.getPlannedEngagements(eligibleEmployees.map((e) => e.id));
                // On and after the start date the planned branch is the one that counts.
                eligibleEmployees = eligibleEmployees.filter((e) => {
                        const placement = placementOn(e, plannedOf.get(e.id), date);
                        return !placement.planned || placement.branchId === shiftRow.branchId;
                });

                // Filter by the shift row's department — only employees whose primary department
                // matches the shift row's department are eligible to be assigned to it.
                // If the shift row has no department set, skip this filter (show all branch employees).
                // SCRUM-794: the department the profile is in on the shift's date.
                if (shiftRow.departmentId) {
                        eligibleEmployees = eligibleEmployees.filter(
                                (e) => placementOn(e, plannedOf.get(e.id), date).departmentId === shiftRow.departmentId,
                        );
                }

                if (requiredRoles.length > 0) {
                        const roleIds = requiredRoles.map((r) => r.roleId);
                        const employeesWithRoles = await db
                                .select({ employeeId: employeeRoles.employeeId })
                                .from(employeeRoles)
                                .where(and(inArray(employeeRoles.roleId, roleIds), scheduleParkPredicate("employee_roles", requestedTenantId)));

                        const eligibleEmployeeIds = new Set(
                                employeesWithRoles.map((e) => e.employeeId),
                        );
                        eligibleEmployees = eligibleEmployees.filter((e) =>
                                eligibleEmployeeIds.has(e.id),
                        );
                }

                const timeOffRecords = await db
                        .select()
                        .from(employeeTimeOff)
                        .where(
                                and(and(
                                        inArray(
                                                employeeTimeOff.employeeId,
                                                eligibleEmployees.map((e) => e.id),
                                        ),
                                        sql`${employeeTimeOff.startDate}::date <= ${date}::date`,
                                        sql`${employeeTimeOff.endDate}::date >= ${date}::date`,
                                ), scheduleParkPredicate("employee_time_off", requestedTenantId)),
                        );

                const employeesOnLeave = new Set(
                        timeOffRecords.map((t) => t.employeeId),
                );
                eligibleEmployees = eligibleEmployees.filter(
                        (e) => !employeesOnLeave.has(e.id),
                );

                // Filter out employees whose weekly off day matches this date
                const dateObj = new Date(date + "T00:00:00");
                const dayOfWeek = dateObj.getUTCDay(); // 0 = Sunday, 1 = Monday, etc.
                eligibleEmployees = eligibleEmployees.filter((e) => {
                        if (!e.weeklyOffDays || e.weeklyOffDays.length === 0) return true;
                        return !e.weeklyOffDays.includes(dayOfWeek);
                });

                // Filter out employees who have overlapping shifts on the same date
                // Time overlap rule: newStart < existingEnd AND existingStart < newEnd (allows back-to-back)
                if (eligibleEmployees.length > 0) {
                        const targetStartMin = this.timeToMinutes(shiftRow.startTime);
                        const targetEndMin = this.timeToMinutes(shiftRow.endTime);

                        const existingAssignments = await db
                                .select({
                                        employeeId: scheduleAssignments.employeeId,
                                        shiftRowId: scheduleAssignments.shiftRowId,
                                })
                                .from(scheduleAssignments)
                                .where(
                                        and(and(
                                                inArray(
                                                        scheduleAssignments.employeeId,
                                                        eligibleEmployees.map((e) => e.id),
                                                ),
                                                eq(scheduleAssignments.shiftDate, date),
                                        ), scheduleParkPredicate("schedule_assignments", requestedTenantId)),
                                );

                        if (existingAssignments.length > 0) {
                                const assignedShiftRowIds = Array.from(
                                        new Set(existingAssignments.map((a) => a.shiftRowId)),
                                );
                                const assignedShiftRows = await db
                                        .select({
                                                id: scheduleShiftRows.id,
                                                startTime: scheduleShiftRows.startTime,
                                                endTime: scheduleShiftRows.endTime,
                                        })
                                        .from(scheduleShiftRows)
                                        .where(and(
                                                inArray(scheduleShiftRows.id, assignedShiftRowIds),
                                                shiftRowEffectiveOn(date),
                                                scheduleParkPredicate("schedule_shift_rows", requestedTenantId),
                                        ));

                                const shiftRowTimes = new Map(
                                        assignedShiftRows.map((r) => [
                                                r.id,
                                                { start: r.startTime, end: r.endTime },
                                        ]),
                                );

                                const employeesWithConflicts = new Set<string>();
                                for (const assignment of existingAssignments) {
                                        const times = shiftRowTimes.get(assignment.shiftRowId);
                                        if (times) {
                                                const existingStartMin = this.timeToMinutes(
                                                        times.start,
                                                );
                                                const existingEndMin = this.timeToMinutes(times.end);
                                                const hasOverlap =
                                                        targetStartMin < existingEndMin &&
                                                        existingStartMin < targetEndMin;
                                                if (hasOverlap) {
                                                        employeesWithConflicts.add(assignment.employeeId);
                                                }
                                        }
                                }

                                eligibleEmployees = eligibleEmployees.filter(
                                        (e) => !employeesWithConflicts.has(e.id),
                                );
                        }
                }

                return eligibleEmployees;
        }

        async getBorrowCandidates(
                shiftRowId: string,
                date: string,
                destinationBranchId: string, requestedTenantId?: string,
        ): Promise<{
                candidates: {
                        employeeId: string;
                        name: string;
                        homeBranchId: string;
                        homeBranchName: string;
                        roles: { id: string; name: string }[];
                        availabilityStatus: "AVAILABLE" | "NOT_AVAILABLE" | "ON_LEAVE";
                        conflictingShiftSummary?: string;
                }[];
                hasSiblingBranches: boolean;
        }> {
                // Get the shift row details
                const [shiftRow] = await db
                        .select()
                        .from(scheduleShiftRows)
                        .where(and(
                                eq(scheduleShiftRows.id, shiftRowId),
                                shiftRowEffectiveOn(date),
                                scheduleParkPredicate("schedule_shift_rows", requestedTenantId),
                        ));
                if (!shiftRow) return { candidates: [], hasSiblingBranches: false };

                // Get the destination branch to find its operator (or tenant for fallback)
                const [destBranch] = await db
                        .select()
                        .from(branches)
                        .where(and(eq(branches.id, destinationBranchId), scheduleParkPredicate("branches", requestedTenantId)));
                if (!destBranch) return { candidates: [], hasSiblingBranches: false };

                // Get required roles for this shift
                const requiredRoles = await db
                        .select({ roleId: scheduleShiftRowRoles.roleId })
                        .from(scheduleShiftRowRoles)
                        .where(and(eq(scheduleShiftRowRoles.shiftRowId, shiftRowId), scheduleParkPredicate("schedule_shift_row_roles", requestedTenantId)));
                const requiredRoleIds = requiredRoles.map((r) => r.roleId);

                // Find sibling branches: use operator scope when configured, otherwise fall
                // back to tenant scope so single-company setups (no operators) still work.
                let siblingBranches: (typeof branches.$inferSelect)[];
                if (destBranch.operatorId) {
                        siblingBranches = await db
                                .select()
                                .from(branches)
                                .where(
                                        and(and(
                                                eq(branches.operatorId, destBranch.operatorId),
                                                sql`${branches.id} != ${destinationBranchId}`,
                                        ), scheduleParkPredicate("branches", requestedTenantId)),
                                );
                } else {
                        siblingBranches = await db
                                .select()
                                .from(branches)
                                .where(
                                        and(and(
                                                eq(branches.tenantId, destBranch.tenantId),
                                                sql`${branches.id} != ${destinationBranchId}`,
                                        ), scheduleParkPredicate("branches", requestedTenantId)),
                                );
                }
                const otherBranchIds = siblingBranches.map((b) => b.id);
                if (otherBranchIds.length === 0)
                        return { candidates: [], hasSiblingBranches: false };

                // Get employees from other branches
                let candidates = await db
                        .select()
                        .from(employees)
                        .where(
                                and(and(
                                        inArray(employees.branchId, otherBranchIds),
                                        eq(employees.employmentState, "ACTIVE"),
                                ), scheduleParkPredicate("employees", requestedTenantId)),
                        );

                if (candidates.length === 0)
                        return { candidates: [], hasSiblingBranches: true };

                // Get roles for all candidate employees
                const candidateIds = candidates.map((c) => c.id);
                const candidateRolesData = await db
                        .select({
                                employeeId: employeeRoles.employeeId,
                                roleId: employeeRoles.roleId,
                                roleName: roles.name,
                        })
                        .from(employeeRoles)
                        .innerJoin(roles, and(eq(employeeRoles.roleId, roles.id), scheduleParkPredicate("roles", requestedTenantId)))
                        .where(and(inArray(employeeRoles.employeeId, candidateIds), scheduleParkPredicate("employee_roles", requestedTenantId)));

                // Group roles by employee
                const rolesByEmployee = new Map<
                        string,
                        { id: string; name: string }[]
                >();
                for (const r of candidateRolesData) {
                        if (!rolesByEmployee.has(r.employeeId)) {
                                rolesByEmployee.set(r.employeeId, []);
                        }
                        rolesByEmployee
                                .get(r.employeeId)!
                                .push({ id: r.roleId, name: r.roleName });
                }

                // Filter candidates by required roles
                if (requiredRoleIds.length > 0) {
                        candidates = candidates.filter((c) => {
                                const empRoles = rolesByEmployee.get(c.id) || [];
                                return empRoles.some((r) => requiredRoleIds.includes(r.id));
                        });
                }

                if (candidates.length === 0)
                        return { candidates: [], hasSiblingBranches: true };

                // Check for time-off on this date (use date-only comparison to handle noon timestamps)
                const timeOffRecords = await db
                        .select()
                        .from(employeeTimeOff)
                        .where(
                                and(and(
                                        inArray(
                                                employeeTimeOff.employeeId,
                                                candidates.map((c) => c.id),
                                        ),
                                        sql`${employeeTimeOff.startDate}::date <= ${date}::date`,
                                        sql`${employeeTimeOff.endDate}::date >= ${date}::date`,
                                ), scheduleParkPredicate("employee_time_off", requestedTenantId)),
                        );
                const employeesOnLeave = new Set(
                        timeOffRecords.map((t) => t.employeeId),
                );

                // Check for weekly off days
                const dateObj = new Date(date + "T00:00:00");
                const dayOfWeek = dateObj.getUTCDay();
                const employeesWithDayOff = new Set(
                        candidates
                                .filter((c) => c.weeklyOffDays?.includes(dayOfWeek))
                                .map((c) => c.id),
                );

                // Check for overlapping shifts
                const targetStartMin = this.timeToMinutes(shiftRow.startTime);
                const targetEndMin = this.timeToMinutes(shiftRow.endTime);

                const existingAssignments = await db
                        .select({
                                employeeId: scheduleAssignments.employeeId,
                                shiftRowId: scheduleAssignments.shiftRowId,
                        })
                        .from(scheduleAssignments)
                        .where(
                                and(and(
                                        inArray(
                                                scheduleAssignments.employeeId,
                                                candidates.map((c) => c.id),
                                        ),
                                        eq(scheduleAssignments.shiftDate, date),
                                ), scheduleParkPredicate("schedule_assignments", requestedTenantId)),
                        );

                // Get shift row times for conflict checking
                const assignedShiftRowIds = Array.from(
                        new Set(existingAssignments.map((a) => a.shiftRowId)),
                );
                let shiftRowTimes = new Map<string, { start: string; end: string }>();
                if (assignedShiftRowIds.length > 0) {
                        const assignedShiftRows = await db
                                .select({
                                        id: scheduleShiftRows.id,
                                        startTime: scheduleShiftRows.startTime,
                                        endTime: scheduleShiftRows.endTime,
                                })
                                .from(scheduleShiftRows)
                                .where(and(
                                        inArray(scheduleShiftRows.id, assignedShiftRowIds),
                                        shiftRowEffectiveOn(date),
                                        scheduleParkPredicate("schedule_shift_rows", requestedTenantId),
                                ));
                        shiftRowTimes = new Map(
                                assignedShiftRows.map((r) => [
                                        r.id,
                                        { start: r.startTime, end: r.endTime },
                                ]),
                        );
                }

                // Find employees with schedule conflicts
                const employeesWithConflicts = new Map<string, string>(); // employeeId -> conflict summary
                for (const assignment of existingAssignments) {
                        const times = shiftRowTimes.get(assignment.shiftRowId);
                        if (times) {
                                const existingStartMin = this.timeToMinutes(times.start);
                                const existingEndMin = this.timeToMinutes(times.end);
                                const hasOverlap =
                                        targetStartMin < existingEndMin &&
                                        existingStartMin < targetEndMin;
                                if (hasOverlap) {
                                        employeesWithConflicts.set(
                                                assignment.employeeId,
                                                `Shift ${times.start.slice(0, 5)}-${times.end.slice(0, 5)}`,
                                        );
                                }
                        }
                }

                // Get branch names
                const branchMap = new Map(siblingBranches.map((b) => [b.id, b.name]));

                // Build result
                return {
                        hasSiblingBranches: true,
                        candidates: candidates
                                .map((c) => {
                                        let availabilityStatus:
                                                | "AVAILABLE"
                                                | "NOT_AVAILABLE"
                                                | "ON_LEAVE" = "AVAILABLE";
                                        let conflictingShiftSummary: string | undefined;

                                        if (
                                                employeesOnLeave.has(c.id) ||
                                                employeesWithDayOff.has(c.id)
                                        ) {
                                                availabilityStatus = "ON_LEAVE";
                                        } else if (employeesWithConflicts.has(c.id)) {
                                                availabilityStatus = "NOT_AVAILABLE";
                                                conflictingShiftSummary = employeesWithConflicts.get(
                                                        c.id,
                                                );
                                        }

                                        return {
                                                employeeId: c.id,
                                                name: c.fullName,
                                                nickname: c.nickname || "",
                                                homeBranchId: c.branchId,
                                                homeBranchName: branchMap.get(c.branchId) || "Unknown",
                                                roles: rolesByEmployee.get(c.id) || [],
                                                availabilityStatus,
                                                conflictingShiftSummary,
                                        };
                                })
                                .sort((a, b) => {
                                        // Sort: AVAILABLE first, then NOT_AVAILABLE, then ON_LEAVE
                                        const order = {
                                                AVAILABLE: 0,
                                                NOT_AVAILABLE: 1,
                                                ON_LEAVE: 2,
                                        };
                                        return (
                                                order[a.availabilityStatus] -
                                                        order[b.availabilityStatus] ||
                                                a.name.localeCompare(b.name)
                                        );
                                }),
                };
        }

        private timeToMinutes(time: string): number {
                const [hours, minutes] = time.split(":").map(Number);
                return hours * 60 + (minutes || 0);
        }

        async canAssignEmployeeToShift(
                employeeId: string,
                shiftRowId: string,
                date: string,
                // SCRUM-1038 — `singleShiftInvitation`: a former employee invited
                // to one shift (lib/singleShift.ts), the only caller that sets it,
                // skips the two checks below that refuse an ended employment.
                options?: { isBorrowed?: boolean; excludeAssignmentId?: string; singleShiftInvitation?: boolean }, requestedTenantId?: string,
                // SCRUM-777 — the undo asks inside its own transaction.
                executor: DbExecutor = db,
        ): Promise<{
                ok: boolean;
                reasonCode?: string;
                message?: string;
                conflictingShift?: {
                        shiftRowId: string;
                        startTime: string;
                        endTime: string;
                };
        }> {
                const isBorrowed = options?.isBorrowed || false;
                const excludeAssignmentId = options?.excludeAssignmentId;
                const [shiftRow] = await executor
                        .select()
                        .from(scheduleShiftRows)
                        .where(and(
                                eq(scheduleShiftRows.id, shiftRowId),
                                shiftRowEffectiveOn(date),
                                scheduleParkPredicate("schedule_shift_rows", requestedTenantId),
                        ));
                if (!shiftRow)
                        return {
                                ok: false,
                                reasonCode: "NOT_FOUND",
                                message: "Shift row not found",
                        };

                const [employee] = await executor
                        .select()
                        .from(employees)
                        .where(and(eq(employees.id, employeeId), scheduleParkPredicate("employees", requestedTenantId)));
                if (!employee)
                        return {
                                ok: false,
                                reasonCode: "NOT_FOUND",
                                message: "Employee not found",
                        };

                // SCRUM-794: an Onboard Again employment planned on this profile
                // counts from its start date: on and after it the profile is in
                // the planned department and branch, and the current
                // employment's last day and Left state do not apply to it. Up to
                // the last working day the current department is as it was.
                const planned = (await this.getPlannedEngagements([employee.id], executor)).get(employee.id);
                const placement = placementOn(employee, planned, date);

                // Check employee start date - cannot assign shifts before employee's start date
                if (employee.startDate) {
                        const shiftDateObj = new Date(date);
                        const startDateObj = new Date(employee.startDate);
                        // Normalize to date-only comparison (ignore time component)
                        shiftDateObj.setHours(0, 0, 0, 0);
                        startDateObj.setHours(0, 0, 0, 0);

                        if (shiftDateObj < startDateObj) {
                                const formattedStartDate = startDateObj
                                        .toISOString()
                                        .split("T")[0];
                                return {
                                        ok: false,
                                        reasonCode: "NOT_YET_STARTED",
                                        message: `Can't assign: employee hasn't started yet. Start date is ${formattedStartDate}.`,
                                };
                        }
                }

                const invited = options?.singleShiftInvitation === true;

                // Check last working day - cannot assign shifts after employee's last working day
                if (employee.lastWorkingDay && !placement.planned && !invited) {
                        const shiftDateObj = new Date(date);
                        const lastDayObj = new Date(employee.lastWorkingDay);
                        // Normalize to date-only comparison (ignore time component)
                        shiftDateObj.setHours(0, 0, 0, 0);
                        lastDayObj.setHours(0, 0, 0, 0);

                        if (shiftDateObj > lastDayObj) {
                                const formattedLastDay = lastDayObj.toISOString().split("T")[0];
                                return {
                                        ok: false,
                                        reasonCode: "EMPLOYMENT_ENDED",
                                        message: `Can't assign: employee's last working day was ${formattedLastDay}.`,
                                };
                        }
                }

                // Check if employee has LEFT (resigned/terminated after last day)
                if (employee.employmentState === "LEFT" && !placement.planned && !invited) {
                        return {
                                ok: false,
                                reasonCode: "EMPLOYMENT_ENDED",
                                message: `Can't assign: employee is no longer employed.`,
                        };
                }

                // Check if already assigned to this specific shift
                const existingThisShift = await executor
                        .select()
                        .from(scheduleAssignments)
                        .where(
                                and(and(
                                        eq(scheduleAssignments.shiftRowId, shiftRowId),
                                        eq(scheduleAssignments.shiftDate, date),
                                        eq(scheduleAssignments.employeeId, employeeId),
                                ), scheduleParkPredicate("schedule_assignments", requestedTenantId)),
                        );
                if (existingThisShift.length > 0) {
                        return {
                                ok: false,
                                reasonCode: "ALREADY_ASSIGNED",
                                message: "Employee is already assigned to this shift.",
                        };
                }

                // 0. Department check: employee's primary department must match the shift row's department.
                // Skip if: the shift row has no departmentId, the employee has no primaryDepartmentId,
                // or this is a borrowed cross-branch assignment (isBorrowed).
                if (
                        shiftRow.departmentId &&
                        placement.departmentId &&
                        !isBorrowed
                ) {
                        if (placement.departmentId !== shiftRow.departmentId) {
                                return {
                                        ok: false,
                                        reasonCode: "DEPT_MISMATCH",
                                        message:
                                                "Can't assign: employee is not in the shift's department.",
                                };
                        }
                }

                // 1. Role qualification check
                const requiredRoles = await executor
                        .select({ roleId: scheduleShiftRowRoles.roleId })
                        .from(scheduleShiftRowRoles)
                        .where(and(eq(scheduleShiftRowRoles.shiftRowId, shiftRowId), scheduleParkPredicate("schedule_shift_row_roles", requestedTenantId)));

                if (requiredRoles.length > 0) {
                        const roleIds = requiredRoles.map((r) => r.roleId);
                        const employeeRoleRecords = await executor
                                .select({ roleId: employeeRoles.roleId })
                                .from(employeeRoles)
                                .where(
                                        and(and(
                                                eq(employeeRoles.employeeId, employeeId),
                                                inArray(employeeRoles.roleId, roleIds),
                                        ), scheduleParkPredicate("employee_roles", requestedTenantId)),
                                );

                        if (employeeRoleRecords.length === 0) {
                                return {
                                        ok: false,
                                        reasonCode: "ROLE_MISMATCH",
                                        message:
                                                "Can't assign: employee isn't qualified for the required role.",
                                };
                        }
                }

                // 2. Branch transfer check - prevent assigning in old branch after transfer effective date
                // BUT allow if it's a borrowed assignment (isBorrowed = true)
                // Get the week plan to find the branch
                const [weekPlan] = await executor
                        .select()
                        .from(scheduleWeekPlans)
                        .where(and(eq(scheduleWeekPlans.id, shiftRow.weekPlanId), scheduleParkPredicate("schedule_week_plans", requestedTenantId)));

                if (weekPlan && !isBorrowed) {
                        const shiftBranchId = weekPlan.branchId;
                        // If employee's current branch doesn't match the shift's branch, check for transfer
                        if (placement.branchId !== shiftBranchId) {
                                // Check if there was a transfer from this branch
                                const transferRecords = await executor
                                        .select()
                                        .from(employeeChanges)
                                        .where(
                                                and(and(
                                                        eq(employeeChanges.employeeId, employeeId),
                                                        eq(employeeChanges.changeType, "branch_transfer"),
                                                        eq(employeeChanges.oldBranchId, shiftBranchId),
                                                        sql`${employeeChanges.effectiveDate}::date <= ${date}::date`,
                                                ), scheduleParkPredicate("employee_changes", requestedTenantId)),
                                        )
                                        .orderBy(desc(employeeChanges.effectiveDate))
                                        .limit(1);

                                if (transferRecords.length > 0) {
                                        return {
                                                ok: false,
                                                reasonCode: "TRANSFERRED",
                                                message:
                                                        "Can't assign: employee has been permanently transferred from this branch.",
                                        };
                                }
                        }
                }

                // 3. Leave / time-off check (use date-only comparison to handle noon timestamps)
                const timeOffRecords = await executor
                        .select()
                        .from(employeeTimeOff)
                        .where(
                                and(and(
                                        eq(employeeTimeOff.employeeId, employeeId),
                                        sql`${employeeTimeOff.startDate}::date <= ${date}::date`,
                                        sql`${employeeTimeOff.endDate}::date >= ${date}::date`,
                                ), scheduleParkPredicate("employee_time_off", requestedTenantId)),
                        );

                if (timeOffRecords.length > 0) {
                        // Check for half-day leave conflict
                        const shiftStartMin = this.timeToMinutes(shiftRow.startTime);
                        const MIDDAY_MINUTES = 13 * 60; // 13:00 boundary between AM and PM

                        for (const leave of timeOffRecords) {
                                if (leave.isHalfDay && leave.halfDayPeriod) {
                                        // AM leave blocks shifts starting before 13:00
                                        if (
                                                leave.halfDayPeriod === "AM" &&
                                                shiftStartMin < MIDDAY_MINUTES
                                        ) {
                                                return {
                                                        ok: false,
                                                        reasonCode: "ON_LEAVE",
                                                        message:
                                                                "Can't assign: employee has AM half-day leave.",
                                                };
                                        }
                                        // PM leave blocks shifts starting at or after 13:00
                                        if (
                                                leave.halfDayPeriod === "PM" &&
                                                shiftStartMin >= MIDDAY_MINUTES
                                        ) {
                                                return {
                                                        ok: false,
                                                        reasonCode: "ON_LEAVE",
                                                        message:
                                                                "Can't assign: employee has PM half-day leave.",
                                                };
                                        }
                                        // Half-day leave for the other period doesn't block this shift
                                        continue;
                                }
                                // Full-day leave blocks all shifts
                                return {
                                        ok: false,
                                        reasonCode: "ON_LEAVE",
                                        message: "Can't assign: employee is on leave or holiday.",
                                };
                        }
                }

                // 4. Weekly day-off check
                const dateObj = new Date(date + "T00:00:00");
                const dayOfWeek = dateObj.getUTCDay();
                if (
                        employee.weeklyOffDays &&
                        employee.weeklyOffDays.includes(dayOfWeek)
                ) {
                        return {
                                ok: false,
                                reasonCode: "DAY_OFF",
                                message:
                                        "Can't assign: this is the employee's scheduled day off.",
                        };
                }

                // 5. Overlapping shift check - employee can have multiple non-overlapping shifts per day
                const targetStartMin = this.timeToMinutes(shiftRow.startTime);
                const targetEndMin = this.timeToMinutes(shiftRow.endTime);

                const assignmentConditions = [
                        eq(scheduleAssignments.employeeId, employeeId),
                        eq(scheduleAssignments.shiftDate, date),
                ];
                if (excludeAssignmentId) {
                        assignmentConditions.push(
                                sql`${scheduleAssignments.id} != ${excludeAssignmentId}`,
                        );
                }
                const existingAssignments = await executor
                        .select({
                                shiftRowId: scheduleAssignments.shiftRowId,
                        })
                        .from(scheduleAssignments)
                        .where(and(and(...assignmentConditions), scheduleParkPredicate("schedule_assignments", requestedTenantId)));

                if (existingAssignments.length > 0) {
                        const assignedShiftRowIds = existingAssignments.map(
                                (a) => a.shiftRowId,
                        );
                        const assignedShiftRows = await executor
                                .select({
                                        id: scheduleShiftRows.id,
                                        startTime: scheduleShiftRows.startTime,
                                        endTime: scheduleShiftRows.endTime,
                                })
                                .from(scheduleShiftRows)
                                .where(and(
                                        inArray(scheduleShiftRows.id, assignedShiftRowIds),
                                        shiftRowEffectiveOn(date),
                                        scheduleParkPredicate("schedule_shift_rows", requestedTenantId),
                                ));

                        for (const existingShift of assignedShiftRows) {
                                const existingStartMin = this.timeToMinutes(
                                        existingShift.startTime,
                                );
                                const existingEndMin = this.timeToMinutes(
                                        existingShift.endTime,
                                );
                                const hasOverlap =
                                        targetStartMin < existingEndMin &&
                                        existingStartMin < targetEndMin;
                                if (hasOverlap) {
                                        return {
                                                ok: false,
                                                reasonCode: "ALREADY_SCHEDULED",
                                                message: `Can't assign: employee has an overlapping shift (${existingShift.startTime.slice(0, 5)}-${existingShift.endTime.slice(0, 5)}).`,
                                                conflictingShift: {
                                                        shiftRowId: existingShift.id,
                                                        startTime: existingShift.startTime,
                                                        endTime: existingShift.endTime,
                                                },
                                        };
                                }
                        }
                }

                return { ok: true };
        }

        // Check if a casual worker can be assigned to a specific shift (no overlapping shifts)
        async canAssignCasualWorkerToShift(
                casualWorkerId: string,
                shiftRowId: string,
                date: string, requestedTenantId?: string,
                // SCRUM-777 — the undo asks inside its own transaction.
                executor: DbExecutor = db,
        ): Promise<{
                ok: boolean;
                reasonCode?: string;
                message?: string;
                conflictingShift?: {
                        shiftRowId: string;
                        startTime: string;
                        endTime: string;
                };
        }> {
                if (requestedTenantId !== undefined) await assertScheduleWriteScope({ casualWorkerId }, requestedTenantId);
                // Get the target shift row to know its time
                const [shiftRow] = await executor
                        .select()
                        .from(scheduleShiftRows)
                        .where(and(
                                eq(scheduleShiftRows.id, shiftRowId),
                                shiftRowEffectiveOn(date),
                                scheduleParkPredicate("schedule_shift_rows", requestedTenantId),
                        ));

                if (!shiftRow) {
                        return {
                                ok: false,
                                reasonCode: "SHIFT_NOT_FOUND",
                                message: "Shift not found",
                        };
                }

                // Check for existing assignments on this date for this casual worker
                const existingAssignments = await executor
                        .select({
                                shiftRowId: scheduleAssignments.shiftRowId,
                        })
                        .from(scheduleAssignments)
                        .where(
                                and(and(
                                        eq(scheduleAssignments.casualWorkerId, casualWorkerId),
                                        eq(scheduleAssignments.shiftDate, date),
                                ), scheduleParkPredicate("schedule_assignments", requestedTenantId)),
                        );

                if (existingAssignments.length > 0) {
                        const assignedShiftRowIds = existingAssignments.map(
                                (a) => a.shiftRowId,
                        );
                        const assignedShiftRows = await executor
                                .select({
                                        id: scheduleShiftRows.id,
                                        startTime: scheduleShiftRows.startTime,
                                        endTime: scheduleShiftRows.endTime,
                                })
                                .from(scheduleShiftRows)
                                .where(and(
                                        inArray(scheduleShiftRows.id, assignedShiftRowIds),
                                        shiftRowEffectiveOn(date),
                                        scheduleParkPredicate("schedule_shift_rows", requestedTenantId),
                                ));

                        // Helper to convert HH:MM time to minutes for easy comparison
                        const timeToMinutes = (time: string): number => {
                                const [hours, minutes] = time.split(":").map(Number);
                                return hours * 60 + minutes;
                        };

                        // Check if target shift overlaps with any existing shift
                        const targetStart = timeToMinutes(shiftRow.startTime);
                        const targetEnd = timeToMinutes(shiftRow.endTime);

                        for (const existingShift of assignedShiftRows) {
                                const existingStart = timeToMinutes(existingShift.startTime);
                                const existingEnd = timeToMinutes(existingShift.endTime);

                                // Shifts overlap if they share any time (not just touching)
                                // Overlap occurs when: targetStart < existingEnd AND targetEnd > existingStart
                                if (targetStart < existingEnd && targetEnd > existingStart) {
                                        console.log(
                                                "[SCHEDULING] Casual worker assignment blocked - shift time overlap:",
                                                {
                                                        casualWorkerId,
                                                        date,
                                                        targetShift: {
                                                                start: shiftRow.startTime,
                                                                end: shiftRow.endTime,
                                                        },
                                                        existingShift: {
                                                                id: existingShift.id,
                                                                start: existingShift.startTime,
                                                                end: existingShift.endTime,
                                                        },
                                                },
                                        );
                                        return {
                                                ok: false,
                                                reasonCode: "SHIFT_OVERLAP",
                                                message: `Can't assign: casual worker already has a shift at this time (${existingShift.startTime.slice(0, 5)}-${existingShift.endTime.slice(0, 5)}).`,
                                                conflictingShift: {
                                                        shiftRowId: existingShift.id,
                                                        startTime: existingShift.startTime,
                                                        endTime: existingShift.endTime,
                                                },
                                        };
                                }
                        }
                }

                return { ok: true };
        }

        // Check if employee has any shift assignment on a given date
        // Optionally exclude a specific assignment ID (useful for move/reassign operations)
        async hasEmployeeShiftOnDate(
                employeeId: string,
                date: string,
                excludeAssignmentId?: string, requestedTenantId?: string,
        ): Promise<boolean> {
                const query = db
                        .select({ id: scheduleAssignments.id })
                        .from(scheduleAssignments)
                        .innerJoin(scheduleShiftRows, and(
                                eq(scheduleAssignments.shiftRowId, scheduleShiftRows.id),
                                scheduleParkPredicate("schedule_shift_rows", requestedTenantId),
                                shiftRowEffectiveOn(scheduleAssignments.shiftDate),
                        ))
                        .where(
                                and(and(
                                        eq(scheduleAssignments.employeeId, employeeId),
                                        eq(scheduleAssignments.shiftDate, date),
                                        excludeAssignmentId
                                                ? ne(scheduleAssignments.id, excludeAssignmentId)
                                                : undefined,
                                ), scheduleParkPredicate("schedule_assignments", requestedTenantId)),
                        )
                        .limit(1);
                const assignments = await query;
                return assignments.length > 0;
        }

        // Check if employee has time-off on a given date
        // Optionally exclude a specific time-off ID (useful for move operations)
        async hasEmployeeTimeOffOnDate(
                employeeId: string,
                date: string,
                excludeTimeOffId?: string, requestedTenantId?: string,
        ): Promise<boolean> {
                const records = await db
                        .select({ id: employeeTimeOff.id })
                        .from(employeeTimeOff)
                        .where(
                                and(and(
                                        eq(employeeTimeOff.employeeId, employeeId),
                                        sql`${employeeTimeOff.startDate}::date <= ${date}::date`,
                                        sql`${employeeTimeOff.endDate}::date >= ${date}::date`,
                                        excludeTimeOffId
                                                ? ne(employeeTimeOff.id, excludeTimeOffId)
                                                : undefined,
                                ), scheduleParkPredicate("employee_time_off", requestedTenantId)),
                        )
                        .limit(1);
                return records.length > 0;
        }

        async getEmployeeAssignmentsOnDate(
                employeeId: string,
                date: string, requestedTenantId?: string,
        ): Promise<ScheduleAssignment[]> {
                const rows = await db
                        .select({ assignment: scheduleAssignments })
                        .from(scheduleAssignments)
                        .innerJoin(scheduleShiftRows, and(
                                eq(scheduleShiftRows.id, scheduleAssignments.shiftRowId),
                                scheduleParkPredicate("schedule_shift_rows", requestedTenantId),
                                shiftRowEffectiveOn(scheduleAssignments.shiftDate),
                        ))
                        .where(
                                and(and(
                                        eq(scheduleAssignments.employeeId, employeeId),
                                        eq(scheduleAssignments.shiftDate, date),
                                ), scheduleParkPredicate("schedule_assignments", requestedTenantId)),
                        );
                return rows.map(row => row.assignment);
        }

        async getBorrowedOutAssignments(
                branchId: string,
                startDate: string,
                endDate: string, requestedTenantId?: string,
        ): Promise<
                {
                        id: string;
                        employeeId: string;
                        employeeName: string;
                        shiftDate: string;
                        startTime: string;
                        endTime: string;
                        shiftLabel: string | null;
                        departmentName: string | null;
                        toBranchId: string;
                        toBranchName: string;
                }[]
        > {
                const result = await db
                        .select({
                                id: scheduleAssignments.id,
                                employeeId: scheduleAssignments.employeeId,
                                employeeNickname: employees.nickname,
                                employeeFullName: employees.fullName,
                                shiftDate: scheduleAssignments.shiftDate,
                                startTime: scheduleShiftRows.startTime,
                                endTime: scheduleShiftRows.endTime,
                                shiftLabel: scheduleShiftRows.label,
                                departmentName: departments.name,
                                toBranchId: scheduleShiftRows.branchId,
                                toBranchName: branches.name,
                        })
                        .from(scheduleAssignments)
                        .innerJoin(
                                employees,
                                and(eq(scheduleAssignments.employeeId, employees.id), scheduleParkPredicate("employees", requestedTenantId)),
                        )
                        .innerJoin(
                                scheduleShiftRows,
                                and(eq(scheduleAssignments.shiftRowId, scheduleShiftRows.id), scheduleParkPredicate("schedule_shift_rows", requestedTenantId)),
                        )
                        .innerJoin(branches, and(eq(scheduleShiftRows.branchId, branches.id), scheduleParkPredicate("branches", requestedTenantId)))
                        .leftJoin(
                                departments,
                                and(eq(scheduleShiftRows.departmentId, departments.id), scheduleParkPredicate("departments", requestedTenantId)),
                        )
                        .where(
                                and(and(
                                        eq(employees.branchId, branchId),
                                        ne(scheduleShiftRows.branchId, branchId),
                                        shiftRowEffectiveOn(scheduleAssignments.shiftDate),
                                        gte(scheduleAssignments.shiftDate, startDate),
                                        lte(scheduleAssignments.shiftDate, endDate),
                                ), scheduleParkPredicate("schedule_assignments", requestedTenantId)),
                        );
                return result.map((r) => ({
                        id: r.id,
                        employeeId: r.employeeId,
                        employeeName:
                                r.employeeNickname?.trim() || r.employeeFullName || "Unknown",
                        shiftDate: r.shiftDate,
                        startTime: r.startTime,
                        endTime: r.endTime,
                        shiftLabel: r.shiftLabel,
                        departmentName: r.departmentName,
                        toBranchId: r.toBranchId,
                        toBranchName: r.toBranchName,
                }));
        }

        async getScheduleTemplates(
                branchId: string,
                departmentId?: string,
                shiftGroupId?: string, requestedTenantId?: string,
        ): Promise<any[]> {
                const conditions = [eq(scheduleTemplates.branchId, branchId)];
                if (shiftGroupId) {
                        conditions.push(eq(scheduleTemplates.shiftGroupId, shiftGroupId));
                } else if (departmentId) {
                        conditions.push(eq(scheduleTemplates.departmentId, departmentId));
                }
                const results = await db
                        .select({
                                template: scheduleTemplates,
                                department: departments,
                                shiftGroup: shiftGroups,
                        })
                        .from(scheduleTemplates)
                        .leftJoin(
                                departments,
                                and(eq(scheduleTemplates.departmentId, departments.id), scheduleParkPredicate("departments", requestedTenantId)),
                        )
                        .leftJoin(
                                shiftGroups,
                                and(eq(scheduleTemplates.shiftGroupId, shiftGroups.id), scheduleParkPredicate("shift_groups", requestedTenantId)),
                        )
                        .where(and(and(...conditions), scheduleParkPredicate("schedule_templates", requestedTenantId)))
                        .orderBy(desc(scheduleTemplates.createdAt));

                return results.map((r) => ({
                        ...r.template,
                        department: r.department || undefined,
                        shiftGroup: r.shiftGroup || undefined,
                }));
        }

        async getScheduleTemplate(
                id: string, requestedTenantId?: string,
        ): Promise<ScheduleTemplateWithDetails | undefined> {
                const [template] = await db
                        .select()
                        .from(scheduleTemplates)
                        .where(and(eq(scheduleTemplates.id, id), scheduleParkPredicate("schedule_templates", requestedTenantId)));

                if (!template) return undefined;

                const [branch] = await db
                        .select()
                        .from(branches)
                        .where(and(eq(branches.id, template.branchId), scheduleParkPredicate("branches", requestedTenantId)));

                const rowsData = await db
                        .select()
                        .from(scheduleTemplateRows)
                        .where(and(eq(scheduleTemplateRows.templateId, id), scheduleParkPredicate("schedule_template_rows", requestedTenantId)))
                        .orderBy(scheduleTemplateRows.rowOrder);

                const allRowIds = rowsData.map((r) => r.id);
                const allRolesData =
                        allRowIds.length > 0
                                ? await db
                                                .select({
                                                        id: scheduleTemplateRowRoles.id,
                                                        tenantId: scheduleTemplateRowRoles.tenantId,
                                                        templateRowId:
                                                                scheduleTemplateRowRoles.templateRowId,
                                                        roleId: scheduleTemplateRowRoles.roleId,
                                                        role: roles,
                                                })
                                                .from(scheduleTemplateRowRoles)
                                                .leftJoin(
                                                        roles,
                                                        and(eq(scheduleTemplateRowRoles.roleId, roles.id), scheduleParkPredicate("roles", requestedTenantId)),
                                                )
                                                .where(
                                                        and(inArray(
                                                                scheduleTemplateRowRoles.templateRowId,
                                                                allRowIds,
                                                        ), scheduleParkPredicate("schedule_template_row_roles", requestedTenantId)),
                                                )
                                : [];

                const deptIds = [
                        ...new Set(rowsData.map((r) => r.departmentId).filter(Boolean)),
                ] as string[];
                const allDepts =
                        deptIds.length > 0
                                ? await db
                                                .select()
                                                .from(departments)
                                                .where(and(inArray(departments.id, deptIds), scheduleParkPredicate("departments", requestedTenantId)))
                                : [];
                const deptMap = new Map(allDepts.map((d) => [d.id, d]));

                const rows = rowsData.map((row) => ({
                        ...row,
                        department: row.departmentId
                                ? deptMap.get(row.departmentId)
                                : undefined,
                        roles: allRolesData
                                .filter((r) => r.templateRowId === row.id)
                                .map((r) => ({
                                        id: r.id,
                                        tenantId: r.tenantId,
                                        templateRowId: r.templateRowId,
                                        roleId: r.roleId,
                                        role: r.role || undefined,
                                })),
                }));

                const [department] = template.departmentId
                        ? await db
                                        .select()
                                        .from(departments)
                                        .where(and(eq(departments.id, template.departmentId), scheduleParkPredicate("departments", requestedTenantId)))
                        : [undefined];

                const [shiftGroup] = template.shiftGroupId
                        ? await db
                                        .select()
                                        .from(shiftGroups)
                                        .where(and(eq(shiftGroups.id, template.shiftGroupId), scheduleParkPredicate("shift_groups", requestedTenantId)))
                        : [undefined];

                return {
                        ...template,
                        branch,
                        department,
                        shiftGroup,
                        rows,
                };
        }

        async createScheduleTemplate(
                template: InsertScheduleTemplate, requestedTenantId?: string,
        ): Promise<ScheduleTemplate> {
                if (requestedTenantId !== undefined) await assertScheduleWriteScope(template, requestedTenantId);
                const [result] = await db
                        .insert(scheduleTemplates)
                        .values(scheduleOwnedValues(template, requestedTenantId))
                        .returning();
                return result;
        }

        async saveWeekAsTemplate(
                weekPlanId: string,
                name: string,
                userId?: string,
                departmentId?: string,
                shiftGroupId?: string,
                branchId?: string,
                weekStartDate?: string, requestedTenantId?: string,
        ): Promise<ScheduleTemplate> {
                if (requestedTenantId !== undefined) await assertScheduleWriteScope({ branchId, departmentId, shiftGroupId }, requestedTenantId);
                let weekPlan: ScheduleWeekPlan | undefined;

                if (weekPlanId) {
                        const [found] = await db
                                .select()
                                .from(scheduleWeekPlans)
                                .where(and(eq(scheduleWeekPlans.id, weekPlanId), scheduleParkPredicate("schedule_week_plans", requestedTenantId)));
                        weekPlan = found;
                }

                // If no plan found by id, auto-create one using branchId + weekStartDate
                if (!weekPlan) {
                        if (!branchId || !weekStartDate)
                                throw new Error("Week plan not found");
                        weekPlan = await this.getOrCreateWeekPlan(
                                branchId,
                                weekStartDate,
                                userId, requestedTenantId,
                        );
                }

                const weekStart = new Date(weekPlan.weekStartDate);
                const weekEnd = new Date(weekStart);
                weekEnd.setDate(weekEnd.getDate() + 6);
                const weekStartStr = weekStart.toISOString().split("T")[0];
                const weekEndStr = weekEnd.toISOString().split("T")[0];

                // For dept templates: find shift rows that have at least one assignment
                // this week where the assigned employee's primaryDepartmentId matches.
                // This is correct because shift_rows.department_id is never written by
                // the UI — the department association lives on the employee.
                let shiftRows: ScheduleShiftRow[];
                // Assignments scoped to the dept filter (populated only for dept templates)
                let deptScopedAssignmentIds: Set<string> | null = null;

                if (departmentId) {
                        // Find all assignments this week for employees in this department.
                        // Filter by date range + branch (via the shift row), not by weekPlanId,
                        // because the weekPlan may have just been auto-created and is empty.
                        const deptAssignments = await db
                                .select({
                                        id: scheduleAssignments.id,
                                        shiftRowId: scheduleAssignments.shiftRowId,
                                        employeeId: scheduleAssignments.employeeId,
                                        shiftDate: scheduleAssignments.shiftDate,
                                })
                                .from(scheduleAssignments)
                                .innerJoin(
                                        employees,
                                        and(eq(scheduleAssignments.employeeId, employees.id), scheduleParkPredicate("employees", requestedTenantId)),
                                )
                                .innerJoin(
                                        scheduleShiftRows,
                                        and(eq(scheduleAssignments.shiftRowId, scheduleShiftRows.id), scheduleParkPredicate("schedule_shift_rows", requestedTenantId)),
                                )
                                .where(
                                        and(and(
                                                eq(scheduleShiftRows.branchId, weekPlan.branchId),
                                                eq(employees.primaryDepartmentId, departmentId),
                                                gte(scheduleAssignments.shiftDate, weekStartStr),
                                                sql`${scheduleAssignments.shiftDate} <= ${weekEndStr}`,
                                        ), scheduleParkPredicate("schedule_assignments", requestedTenantId)),
                                );

                        // Collect the distinct shift rows referenced by those assignments
                        const deptShiftRowIds = [
                                ...new Set(deptAssignments.map((a) => a.shiftRowId)),
                        ];
                        deptScopedAssignmentIds = new Set(deptAssignments.map((a) => a.id));

                        shiftRows =
                                deptShiftRowIds.length > 0
                                        ? await db
                                                        .select()
                                                        .from(scheduleShiftRows)
                                                        .where(
                                                                and(and(
                                                                        inArray(
                                                                                scheduleShiftRows.id,
                                                                                deptShiftRowIds,
                                                                        ),
                                                                        or(
                                                                                isNull(
                                                                                        scheduleShiftRows.activeUntilDate,
                                                                                ),
                                                                                sql`${scheduleShiftRows.activeUntilDate} >= CURRENT_DATE`,
                                                                        ),
                                                                ), scheduleParkPredicate("schedule_shift_rows", requestedTenantId)),
                                                        )
                                                        .orderBy(scheduleShiftRows.rowOrder)
                                        : [];
                } else {
                        // Shift-group template: filter shift rows directly by shift group
                        const shiftRowConditions: any[] = [
                                eq(scheduleShiftRows.branchId, weekPlan.branchId),
                                or(
                                        isNull(scheduleShiftRows.activeUntilDate),
                                        sql`${scheduleShiftRows.activeUntilDate} >= CURRENT_DATE`,
                                ),
                        ];
                        if (shiftGroupId) {
                                shiftRowConditions.push(
                                        eq(scheduleShiftRows.shiftGroupId, shiftGroupId),
                                );
                        }
                        shiftRows = await db
                                .select()
                                .from(scheduleShiftRows)
                                .where(and(and(...shiftRowConditions), scheduleParkPredicate("schedule_shift_rows", requestedTenantId)))
                                .orderBy(scheduleShiftRows.rowOrder);

                        if (shiftRows.length === 0) {
                                throw new Error(
                                        "No shift rows found for the selected shift group",
                                );
                        }
                }

                const [template] = await db
                        .insert(scheduleTemplates)
                        .values(scheduleOwnedValues({
                                tenantId: weekPlan.tenantId,
                                branchId: weekPlan.branchId,
                                departmentId: departmentId || null,
                                shiftGroupId: shiftGroupId || null,
                                name,
                                sourceWeekPlanId: weekPlan.id,
                                createdBy: userId,
                        }, requestedTenantId))
                        .returning();

                const allRowIds = shiftRows.map((r) => r.id);
                const allRoles =
                        allRowIds.length > 0
                                ? await db
                                                .select()
                                                .from(scheduleShiftRowRoles)
                                                .where(
                                                        and(inArray(
                                                                scheduleShiftRowRoles.shiftRowId,
                                                                allRowIds,
                                                        ), scheduleParkPredicate("schedule_shift_row_roles", requestedTenantId)),
                                                )
                                : [];

                const seen = new Map<string, number>();
                const uniqueShiftRows: typeof shiftRows = [];
                for (const row of shiftRows) {
                        const key = `${row.label}|${row.startTime}|${row.endTime}|${row.shiftGroupId || ""}`;
                        if (!seen.has(key)) {
                                seen.set(key, uniqueShiftRows.length);
                                uniqueShiftRows.push(row);
                        }
                }

                const templateRowValues = uniqueShiftRows.map((row, i) => ({
                        tenantId: weekPlan.tenantId,
                        templateId: template.id,
                        departmentId: departmentId || row.departmentId,
                        shiftGroupId: row.shiftGroupId || null,
                        rowOrder: i,
                        label: row.label,
                        startTime: row.startTime,
                        endTime: row.endTime,
                        staffRequired: row.staffRequired,
                        staffRequiredByDay: row.staffRequiredByDay,
                        colorIndex: row.colorIndex ?? i,
                        breakEnabled: row.breakEnabled,
                        breakDurationMinutes: row.breakDurationMinutes,
                        breakBaseOffsetMinutes: row.breakBaseOffsetMinutes,
                        breakStaggerMinutes: row.breakStaggerMinutes,
                }));

                const insertedRows =
                        templateRowValues.length > 0
                                ? await db
                                                .insert(scheduleTemplateRows)
                                                .values(scheduleOwnedValues(templateRowValues, requestedTenantId))
                                                .returning()
                                : [];

                const shiftRowIdToTemplateRowId = new Map<string, string>();
                uniqueShiftRows.forEach((sr, i) =>
                        shiftRowIdToTemplateRowId.set(sr.id, insertedRows[i].id),
                );
                for (const row of shiftRows) {
                        if (!shiftRowIdToTemplateRowId.has(row.id)) {
                                const key = `${row.label}|${row.startTime}|${row.endTime}|${row.shiftGroupId || ""}`;
                                const idx = seen.get(key)!;
                                shiftRowIdToTemplateRowId.set(row.id, insertedRows[idx].id);
                        }
                }

                const roleValues = allRoles.map((r) => ({
                        tenantId: weekPlan.tenantId,
                        templateRowId: shiftRowIdToTemplateRowId.get(r.shiftRowId)!,
                        roleId: r.roleId,
                }));

                if (roleValues.length > 0) {
                        await db.insert(scheduleTemplateRowRoles).values(scheduleOwnedValues(roleValues, requestedTenantId));
                }

                // Save assignments from the source week.
                // For dept templates, only save assignments for employees in that dept.
                const weekAssignments = await db
                        .select()
                        .from(scheduleAssignments)
                        .where(
                                and(and(
                                        inArray(scheduleAssignments.shiftRowId, allRowIds),
                                        gte(scheduleAssignments.shiftDate, weekStartStr),
                                        sql`${scheduleAssignments.shiftDate} <= ${weekEndStr}`,
                                ), scheduleParkPredicate("schedule_assignments", requestedTenantId)),
                        );

                const filteredAssignments = deptScopedAssignmentIds
                        ? weekAssignments.filter((a) => deptScopedAssignmentIds!.has(a.id))
                        : weekAssignments;

                if (filteredAssignments.length > 0) {
                        const templateAssignmentValues: InsertScheduleTemplateAssignment[] =
                                [];
                        for (const a of filteredAssignments) {
                                const templateRowId = shiftRowIdToTemplateRowId.get(
                                        a.shiftRowId,
                                );
                                if (!templateRowId || !a.employeeId) continue;
                                const shiftDate = new Date(a.shiftDate);
                                const dayOfWeek = (shiftDate.getDay() + 6) % 7; // Convert JS Sunday=0 to Mon=0
                                templateAssignmentValues.push({
                                        templateRowId,
                                        dayOfWeek,
                                        employeeId: a.employeeId,
                                });
                        }
                        if (templateAssignmentValues.length > 0) {
                                const insertedTemplateAssignments = await db
                                        .insert(scheduleTemplateAssignments)
                                        .values(templateAssignmentValues)
                                        .returning();

                                // Save duty blocks linked to each assignment.
                                // Map original assignment id → inserted template assignment id.
                                const assignmentIdToTemplateAssignmentId = new Map<
                                        string,
                                        string
                                >();
                                filteredAssignments.forEach((a, i) => {
                                        const templateRowId = shiftRowIdToTemplateRowId.get(
                                                a.shiftRowId,
                                        );
                                        if (!templateRowId || !a.employeeId) return;
                                        assignmentIdToTemplateAssignmentId.set(
                                                a.id,
                                                insertedTemplateAssignments[i].id,
                                        );
                                });

                                const sourceAssignmentIds = filteredAssignments.map(
                                        (a) => a.id,
                                );
                                const sourceDutyBlocks =
                                        sourceAssignmentIds.length > 0
                                                ? await db
                                                                .select()
                                                                .from(dutyBlocks)
                                                                .where(
                                                                        and(inArray(
                                                                                dutyBlocks.assignmentId,
                                                                                sourceAssignmentIds,
                                                                        ), scheduleParkPredicate("duty_blocks", requestedTenantId)),
                                                                )
                                                : [];

                                if (sourceDutyBlocks.length > 0) {
                                        const dutyBlockValues: InsertScheduleTemplateDutyBlock[] =
                                                sourceDutyBlocks
                                                        .map((db_) => {
                                                                const templateAssignmentId =
                                                                        assignmentIdToTemplateAssignmentId.get(
                                                                                db_.assignmentId,
                                                                        );
                                                                if (!templateAssignmentId) return null;
                                                                return {
                                                                        templateAssignmentId,
                                                                        dutyTypeId: db_.dutyTypeId,
                                                                        dutyName: db_.dutyName,
                                                                        startTime: db_.startTime,
                                                                        endTime: db_.endTime,
                                                                        notes: db_.notes,
                                                                } as InsertScheduleTemplateDutyBlock;
                                                        })
                                                        .filter(
                                                                (v): v is InsertScheduleTemplateDutyBlock =>
                                                                        v !== null,
                                                        );

                                        if (dutyBlockValues.length > 0) {
                                                await db
                                                        .insert(scheduleTemplateDutyBlocks)
                                                        .values(dutyBlockValues);
                                        }
                                }
                        }
                }

                // Save time-off from the source week.
                // For dept templates, only capture time-off for employees in that dept.
                const timeOffConditions: any[] = [
                        eq(employeeTimeOff.branchId, weekPlan.branchId),
                        gte(employeeTimeOff.startDate, new Date(weekStartStr)),
                        sql`${employeeTimeOff.startDate} <= ${weekEndStr}::date`,
                ];
                if (departmentId) {
                        // Scope to employees whose primaryDepartmentId matches
                        const deptEmployeeIds = await db
                                .select({ id: employees.id })
                                .from(employees)
                                .where(and(eq(employees.primaryDepartmentId, departmentId), scheduleParkPredicate("employees", requestedTenantId)))
                                .then((rows) => rows.map((r) => r.id));
                        if (deptEmployeeIds.length > 0) {
                                timeOffConditions.push(
                                        inArray(employeeTimeOff.employeeId, deptEmployeeIds),
                                );
                        } else {
                                // No employees in dept — skip time-off entirely
                                return template;
                        }
                }
                const weekTimeOff = await db
                        .select()
                        .from(employeeTimeOff)
                        .where(and(and(...timeOffConditions), scheduleParkPredicate("employee_time_off", requestedTenantId)));

                if (weekTimeOff.length > 0) {
                        const templateTimeOffValues: InsertScheduleTemplateTimeOff[] = [];
                        for (const t of weekTimeOff) {
                                const offDate = new Date(t.startDate);
                                const dayOfWeek = (offDate.getDay() + 6) % 7;
                                templateTimeOffValues.push({
                                        tenantId: weekPlan.tenantId,
                                        templateId: template.id,
                                        dayOfWeek,
                                        employeeId: t.employeeId,
                                        type: t.type,
                                });
                        }
                        if (templateTimeOffValues.length > 0) {
                                await db
                                        .insert(scheduleTemplateTimeOff)
                                        .values(scheduleOwnedValues(templateTimeOffValues, requestedTenantId));
                        }
                }

                return template;
        }

        async applyTemplate(
                templateId: string,
                weekPlanId: string,
                userId?: string, requestedTenantId?: string,
                // SCRUM-777 — the rows this apply itself writes, for "Undo this action".
                writes?: ScheduleWriteLog,
        ): Promise<void> {
                const template = await this.getScheduleTemplate(templateId, requestedTenantId);
                if (!template) throw new Error("Template not found");

                const [weekPlan] = await db
                        .select()
                        .from(scheduleWeekPlans)
                        .where(and(eq(scheduleWeekPlans.id, weekPlanId), scheduleParkPredicate("schedule_week_plans", requestedTenantId)));

                if (!weekPlan) throw new Error("Week plan not found");

                // Query existing shift rows by branch (not weekPlanId) since shift rows are now branch-level
                const existingRows = await db
                        .select()
                        .from(scheduleShiftRows)
                        .where(
                                and(and(
                                        eq(scheduleShiftRows.branchId, weekPlan.branchId),
                                        or(
                                                isNull(scheduleShiftRows.activeUntilDate),
                                                sql`${scheduleShiftRows.activeUntilDate} >= CURRENT_DATE`,
                                        ),
                                ), scheduleParkPredicate("schedule_shift_rows", requestedTenantId)),
                        );

                for (const templateRow of template.rows) {
                        const exactMatch = existingRows.find(
                                (existing) =>
                                        existing.label === templateRow.label &&
                                        existing.startTime === templateRow.startTime &&
                                        existing.endTime === templateRow.endTime &&
                                        existing.shiftGroupId === templateRow.shiftGroupId,
                        );
                        if (exactMatch) continue;

                        // Check if a row with the same label + group exists but with different times
                        // (e.g., hours were updated in the template). Update the existing row instead of creating a duplicate.
                        const sameNameRow = existingRows.find(
                                (existing) =>
                                        existing.label === templateRow.label &&
                                        existing.shiftGroupId === templateRow.shiftGroupId &&
                                        (existing.startTime !== templateRow.startTime ||
                                                existing.endTime !== templateRow.endTime),
                        );
                        if (sameNameRow) {
                                const changedRows = await db
                                        .update(scheduleShiftRows)
                                        .set(scheduleOwnedValues({
                                                startTime: templateRow.startTime,
                                                endTime: templateRow.endTime,
                                                staffRequired:
                                                        templateRow.staffRequired ??
                                                        sameNameRow.staffRequired,
                                                breakEnabled:
                                                        templateRow.breakEnabled ??
                                                        sameNameRow.breakEnabled,
                                                breakDurationMinutes:
                                                        templateRow.breakDurationMinutes ??
                                                        sameNameRow.breakDurationMinutes,
                                                breakBaseOffsetMinutes:
                                                        templateRow.breakBaseOffsetMinutes ??
                                                        sameNameRow.breakBaseOffsetMinutes,
                                                breakStaggerMinutes:
                                                        templateRow.breakStaggerMinutes ??
                                                        sameNameRow.breakStaggerMinutes,
                                        }, requestedTenantId))
                                        .where(and(eq(scheduleShiftRows.id, sameNameRow.id), scheduleParkPredicate("schedule_shift_rows", requestedTenantId)))
                                        .returning();
                                for (const changed of changedRows) noteScheduleUpdate(writes, "shiftRows", sameNameRow, changed);
                                continue;
                        }

                        const today = new Date().toISOString().split("T")[0];
                        const [newRow] = await db
                                .insert(scheduleShiftRows)
                                .values(scheduleOwnedValues({
                                        tenantId: weekPlan.tenantId,
                                        branchId: weekPlan.branchId,
                                        departmentId: templateRow.departmentId,
                                        shiftGroupId: templateRow.shiftGroupId,
                                        rowOrder: templateRow.rowOrder,
                                        label: templateRow.label,
                                        startTime: templateRow.startTime,
                                        endTime: templateRow.endTime,
                                        staffRequired: templateRow.staffRequired ?? 1,
                                        staffRequiredByDay: templateRow.staffRequiredByDay,
                                        colorIndex: templateRow.colorIndex,
                                        breakEnabled: templateRow.breakEnabled,
                                        breakDurationMinutes: templateRow.breakDurationMinutes,
                                        breakBaseOffsetMinutes: templateRow.breakBaseOffsetMinutes,
                                        breakStaggerMinutes: templateRow.breakStaggerMinutes,
                                        activeFromDate: today,
                                        createdBy: userId,
                                }, requestedTenantId))
                                .returning();
                        noteScheduleWrites(writes, "created", "shiftRows", [newRow]);

                        if (templateRow.roles.length > 0) {
                                const newRoles = await db
                                        .insert(scheduleShiftRowRoles)
                                        .values(
                                                scheduleOwnedValues(templateRow.roles.map((r) => ({
                                                        tenantId: weekPlan.tenantId,
                                                        shiftRowId: newRow.id,
                                                        roleId: r.roleId,
                                                })), requestedTenantId),
                                        )
                                        .returning();
                                noteScheduleWrites(writes, "created", "rowRoles", newRoles);
                        }
                }
        }

        async deleteScheduleTemplate(id: string, requestedTenantId?: string): Promise<void> {
                await assertScheduleDeleteScope("schedule_templates", [id], requestedTenantId);
                await db.delete(scheduleTemplates).where(and(eq(scheduleTemplates.id, id), scheduleParkPredicate("schedule_templates", requestedTenantId)));
        }

        async previewTemplateApply(
                templateId: string,
                branchId: string,
                weekStartDate: string, requestedTenantId?: string,
        ): Promise<{
                templateRows: number;
                rowsToAdd: Array<{
                        label: string | null;
                        startTime: string;
                        endTime: string;
                        shiftGroupName?: string;
                        departmentName?: string;
                }>;
                rowsAlreadyExist: Array<{
                        label: string | null;
                        startTime: string;
                        endTime: string;
                        shiftGroupName?: string;
                        departmentName?: string;
                }>;
                assignmentsToApply: number;
                assignmentsIneligible: number;
                timeOffToApply: number;
        }> {
                if (requestedTenantId !== undefined) await assertScheduleWriteScope({ branchId }, requestedTenantId);
                const template = await this.getScheduleTemplate(templateId, requestedTenantId);
                if (!template) throw new Error("Template not found");

                // Query existing active shift rows by branch (not weekPlan-scoped)
                const existingRows = await db
                        .select({
                                id: scheduleShiftRows.id,
                                label: scheduleShiftRows.label,
                                startTime: scheduleShiftRows.startTime,
                                endTime: scheduleShiftRows.endTime,
                                shiftGroupId: scheduleShiftRows.shiftGroupId,
                                departmentId: scheduleShiftRows.departmentId,
                        })
                        .from(scheduleShiftRows)
                        .where(
                                and(and(
                                        eq(scheduleShiftRows.branchId, branchId),
                                        or(
                                                isNull(scheduleShiftRows.activeUntilDate),
                                                sql`${scheduleShiftRows.activeUntilDate} >= CURRENT_DATE`,
                                        ),
                                ), scheduleParkPredicate("schedule_shift_rows", requestedTenantId)),
                        );

                const rowsToAdd: Array<{
                        label: string | null;
                        startTime: string;
                        endTime: string;
                        shiftGroupName?: string;
                        departmentName?: string;
                }> = [];
                const rowsAlreadyExist: Array<{
                        label: string | null;
                        startTime: string;
                        endTime: string;
                        shiftGroupName?: string;
                        departmentName?: string;
                }> = [];
                const templateRowIdToShiftRowId = new Map<string, string>();

                for (const templateRow of template.rows) {
                        const info = {
                                label: templateRow.label,
                                startTime: templateRow.startTime,
                                endTime: templateRow.endTime,
                                shiftGroupName: template.shiftGroup?.name,
                                departmentName: templateRow.department?.name,
                        };

                        const existing = existingRows.find(
                                (e) =>
                                        e.label === templateRow.label &&
                                        e.startTime === templateRow.startTime &&
                                        e.endTime === templateRow.endTime &&
                                        (e.departmentId || null) ===
                                                (templateRow.departmentId || null) &&
                                        (e.shiftGroupId || null) ===
                                                (templateRow.shiftGroupId || null),
                        );

                        if (existing) {
                                rowsAlreadyExist.push(info);
                                templateRowIdToShiftRowId.set(templateRow.id, existing.id);
                        } else {
                                rowsToAdd.push(info);
                        }
                }

                // Count assignments from the template that would be applied to this week
                const allTemplateRowIds = template.rows.map((r) => r.id);
                const templateAssignments =
                        allTemplateRowIds.length > 0
                                ? await db
                                                .select()
                                                .from(scheduleTemplateAssignments)
                                                .where(
                                                        and(inArray(
                                                                scheduleTemplateAssignments.templateRowId,
                                                                allTemplateRowIds,
                                                        ), scheduleParkPredicate("schedule_template_assignments", requestedTenantId)),
                                                )
                                : [];

                // Check existing assignments in target week to count net new ones
                const targetWeekStart = new Date(weekStartDate + "T00:00:00Z");
                const targetWeekEnd = new Date(targetWeekStart);
                targetWeekEnd.setDate(targetWeekEnd.getDate() + 6);
                const targetStartStr = weekStartDate;
                const targetEndStr = targetWeekEnd.toISOString().split("T")[0];

                const targetShiftRowIds = [
                        ...new Set(
                                templateAssignments
                                        .map((a) => templateRowIdToShiftRowId.get(a.templateRowId))
                                        .filter(Boolean),
                        ),
                ] as string[];

                const existingAssignments =
                        targetShiftRowIds.length > 0
                                ? await db
                                                .select()
                                                .from(scheduleAssignments)
                                                .where(
                                                        and(and(
                                                                inArray(
                                                                        scheduleAssignments.shiftRowId,
                                                                        targetShiftRowIds,
                                                                ),
                                                                gte(
                                                                        scheduleAssignments.shiftDate,
                                                                        targetStartStr,
                                                                ),
                                                                sql`${scheduleAssignments.shiftDate} <= ${targetEndStr}`,
                                                        ), scheduleParkPredicate("schedule_assignments", requestedTenantId)),
                                                )
                                : [];

                const existingAssignmentKeys = new Set(
                        existingAssignments.map(
                                (a) => `${a.shiftRowId}|${a.shiftDate}|${a.employeeId}`,
                        ),
                );

                // Count what applyTemplateAdditive does: assignments on rows that
                // already exist (skipping ones already there and people who can no
                // longer take the shift) AND assignments on the rows it will add.
                // A row that does not exist yet cannot be checked for eligibility
                // here, so those are counted as attempts; the apply skips anyone
                // ineligible, which the dialog says.
                let assignmentsToApply = 0;
                let assignmentsIneligible = 0;
                for (const ta of templateAssignments) {
                        const targetDate = new Date(targetWeekStart);
                        targetDate.setDate(targetDate.getDate() + ta.dayOfWeek);
                        const shiftDate = targetDate.toISOString().split("T")[0];
                        const shiftRowId = templateRowIdToShiftRowId.get(ta.templateRowId);
                        if (!shiftRowId) {
                                assignmentsToApply++;
                                continue;
                        }
                        const key = `${shiftRowId}|${shiftDate}|${ta.employeeId}`;
                        if (existingAssignmentKeys.has(key)) continue;
                        const validation = await this.canAssignEmployeeToShift(
                                ta.employeeId,
                                shiftRowId,
                                shiftDate,
                                { isBorrowed: false }, requestedTenantId,
                        );
                        if (validation.ok) assignmentsToApply++;
                        else assignmentsIneligible++;
                }

                // Count time-off entries that would be applied
                const templateTimeOffEntries = await db
                        .select()
                        .from(scheduleTemplateTimeOff)
                        .where(and(eq(scheduleTemplateTimeOff.templateId, templateId), scheduleParkPredicate("schedule_template_time_off", requestedTenantId)));

                const existingTimeOff =
                        templateTimeOffEntries.length > 0
                                ? await db
                                                .select()
                                                .from(employeeTimeOff)
                                                .where(
                                                        and(and(
                                                                eq(employeeTimeOff.branchId, branchId),
                                                                gte(
                                                                        employeeTimeOff.startDate,
                                                                        new Date(targetStartStr),
                                                                ),
                                                                sql`${employeeTimeOff.startDate} <= ${targetEndStr}::date`,
                                                        ), scheduleParkPredicate("employee_time_off", requestedTenantId)),
                                                )
                                : [];
                const existingTimeOffKeys = new Set(
                        existingTimeOff.map((t) => {
                                const d = new Date(t.startDate);
                                return `${d.toISOString().split("T")[0]}|${t.employeeId}`;
                        }),
                );

                let timeOffToApply = 0;
                for (const tt of templateTimeOffEntries) {
                        const targetDate = new Date(targetWeekStart);
                        targetDate.setDate(targetDate.getDate() + tt.dayOfWeek);
                        const dateStr = targetDate.toISOString().split("T")[0];
                        if (!existingTimeOffKeys.has(`${dateStr}|${tt.employeeId}`))
                                timeOffToApply++;
                }

                return {
                        templateRows: template.rows.length,
                        rowsToAdd,
                        rowsAlreadyExist,
                        assignmentsToApply,
                        assignmentsIneligible,
                        timeOffToApply,
                };
        }

        async applyTemplateAdditive(
                templateId: string,
                branchId: string,
                weekStartDate: string,
                userId: string, requestedTenantId?: string,
                // SCRUM-777 — the rows this apply itself writes, for "Undo this action".
                writes?: ScheduleWriteLog,
        ): Promise<{ rowsAdded: number; rowsSkipped: number }> {
                const template = await this.getScheduleTemplate(templateId, requestedTenantId);
                if (!template) throw new Error("Template not found");

                const tenantId = template.tenantId;
                // Still create/get the week plan for assignment tracking purposes
                const weekPlan = await this.getOrCreateWeekPlan(
                        branchId,
                        weekStartDate,
                        userId, requestedTenantId,
                );

                // Query existing active shift rows by branch (not weekPlan-scoped)
                const existingRows = await db
                        .select()
                        .from(scheduleShiftRows)
                        .where(
                                and(and(
                                        eq(scheduleShiftRows.branchId, branchId),
                                        or(
                                                isNull(scheduleShiftRows.activeUntilDate),
                                                sql`${scheduleShiftRows.activeUntilDate} >= CURRENT_DATE`,
                                        ),
                                ), scheduleParkPredicate("schedule_shift_rows", requestedTenantId)),
                        );

                let rowsAdded = 0;
                let rowsSkipped = 0;
                const templateRowIdToShiftRowId = new Map<string, string>();

                for (const templateRow of template.rows) {
                        const matchingExisting = existingRows.find(
                                (existing) =>
                                        existing.label === templateRow.label &&
                                        existing.startTime === templateRow.startTime &&
                                        existing.endTime === templateRow.endTime &&
                                        (existing.departmentId || null) ===
                                                (templateRow.departmentId || null) &&
                                        (existing.shiftGroupId || null) ===
                                                (templateRow.shiftGroupId || null),
                        );

                        if (matchingExisting) {
                                templateRowIdToShiftRowId.set(
                                        templateRow.id,
                                        matchingExisting.id,
                                );
                                rowsSkipped++;
                                continue;
                        }

                        const today = new Date().toISOString().split("T")[0];
                        const [newRow] = await db
                                .insert(scheduleShiftRows)
                                .values(scheduleOwnedValues({
                                        tenantId,
                                        branchId,
                                        departmentId: templateRow.departmentId || null,
                                        shiftGroupId: templateRow.shiftGroupId || null,
                                        rowOrder: templateRow.rowOrder,
                                        label: templateRow.label,
                                        startTime: templateRow.startTime,
                                        endTime: templateRow.endTime,
                                        staffRequired: templateRow.staffRequired ?? 1,
                                        staffRequiredByDay: templateRow.staffRequiredByDay,
                                        colorIndex: templateRow.colorIndex,
                                        breakEnabled: templateRow.breakEnabled,
                                        breakDurationMinutes: templateRow.breakDurationMinutes,
                                        breakBaseOffsetMinutes: templateRow.breakBaseOffsetMinutes,
                                        breakStaggerMinutes: templateRow.breakStaggerMinutes,
                                        activeFromDate: today,
                                        createdBy: userId,
                                }, requestedTenantId))
                                .returning();
                        noteScheduleWrites(writes, "created", "shiftRows", [newRow]);

                        templateRowIdToShiftRowId.set(templateRow.id, newRow.id);

                        if (templateRow.roles.length > 0) {
                                const newRoles = await db
                                        .insert(scheduleShiftRowRoles)
                                        .values(
                                                scheduleOwnedValues(templateRow.roles.map((r) => ({
                                                        tenantId,
                                                        shiftRowId: newRow.id,
                                                        roleId: r.roleId,
                                                })), requestedTenantId),
                                        )
                                        .returning();
                                noteScheduleWrites(writes, "created", "rowRoles", newRoles);
                        }

                        rowsAdded++;
                }

                // Apply assignments from template
                const allTemplateRowIds = template.rows.map((r) => r.id);
                const templateAssignments =
                        allTemplateRowIds.length > 0
                                ? await db
                                                .select()
                                                .from(scheduleTemplateAssignments)
                                                .where(
                                                        and(inArray(
                                                                scheduleTemplateAssignments.templateRowId,
                                                                allTemplateRowIds,
                                                        ), scheduleParkPredicate("schedule_template_assignments", requestedTenantId)),
                                                )
                                : [];

                let assignmentsApplied = 0;
                if (templateAssignments.length > 0) {
                        const targetWeekStart = new Date(weekStartDate + "T00:00:00Z");

                        // Get existing assignments for this week to avoid duplicates
                        const targetWeekEnd = new Date(targetWeekStart);
                        targetWeekEnd.setDate(targetWeekEnd.getDate() + 6);
                        const targetStartStr = weekStartDate;
                        const targetEndStr = targetWeekEnd.toISOString().split("T")[0];

                        const targetShiftRowIds = [
                                ...new Set(
                                        templateAssignments
                                                .map((a) =>
                                                        templateRowIdToShiftRowId.get(a.templateRowId),
                                                )
                                                .filter(Boolean),
                                ),
                        ] as string[];
                        const existingAssignments =
                                targetShiftRowIds.length > 0
                                        ? await db
                                                        .select()
                                                        .from(scheduleAssignments)
                                                        .where(
                                                                and(and(
                                                                        inArray(
                                                                                scheduleAssignments.shiftRowId,
                                                                                targetShiftRowIds,
                                                                        ),
                                                                        gte(
                                                                                scheduleAssignments.shiftDate,
                                                                                targetStartStr,
                                                                        ),
                                                                        sql`${scheduleAssignments.shiftDate} <= ${targetEndStr}`,
                                                                ), scheduleParkPredicate("schedule_assignments", requestedTenantId)),
                                                        )
                                        : [];

                        const existingAssignmentKeys = new Set(
                                existingAssignments.map(
                                        (a) => `${a.shiftRowId}|${a.shiftDate}|${a.employeeId}`,
                                ),
                        );

                        // Track which templateAssignment id maps to each entry so we can later
                        // look up the corresponding duty blocks to recreate.
                        const newAssignments: {
                                tenantId: string;
                                weekPlanId: string;
                                shiftRowId: string;
                                shiftDate: string;
                                employeeId: string;
                        }[] = [];
                        const newAssignmentTemplateIds: string[] = []; // parallel array: templateAssignment.id for each newAssignment
                        for (const ta of templateAssignments) {
                                const shiftRowId = templateRowIdToShiftRowId.get(
                                        ta.templateRowId,
                                );
                                if (!shiftRowId) continue;

                                const targetDate = new Date(targetWeekStart);
                                targetDate.setDate(targetDate.getDate() + ta.dayOfWeek);
                                const shiftDate = targetDate.toISOString().split("T")[0];

                                const key = `${shiftRowId}|${shiftDate}|${ta.employeeId}`;
                                if (existingAssignmentKeys.has(key)) continue;

                                // Validate the employee is still eligible. This catches cases where the
                                // employee has left, changed role, or is on leave since the template was saved.
                                const validation = await this.canAssignEmployeeToShift(
                                        ta.employeeId,
                                        shiftRowId,
                                        shiftDate,
                                        { isBorrowed: false }, requestedTenantId,
                                );
                                if (!validation.ok) continue;

                                newAssignments.push({
                                        tenantId,
                                        weekPlanId: weekPlan.id,
                                        shiftRowId,
                                        shiftDate,
                                        employeeId: ta.employeeId,
                                });
                                newAssignmentTemplateIds.push(ta.id);
                        }

                        if (newAssignments.length > 0) {
                                const insertedAssignments = await db
                                        .insert(scheduleAssignments)
                                        .values(scheduleOwnedValues(newAssignments, requestedTenantId))
                                        .returning();
                                assignmentsApplied = insertedAssignments.length;
                                noteScheduleWrites(writes, "created", "assignments", insertedAssignments);

                                // Recreate duty blocks for each newly-created assignment.
                                const allTemplateDutyBlocks =
                                        newAssignmentTemplateIds.length > 0
                                                ? await db
                                                                .select()
                                                                .from(scheduleTemplateDutyBlocks)
                                                                .where(
                                                                        and(inArray(
                                                                                scheduleTemplateDutyBlocks.templateAssignmentId,
                                                                                newAssignmentTemplateIds,
                                                                        ), scheduleParkPredicate("schedule_template_duty_blocks", requestedTenantId)),
                                                                )
                                                : [];

                                if (allTemplateDutyBlocks.length > 0) {
                                        const dutyBlocksToInsert: (typeof dutyBlocks.$inferInsert)[] =
                                                [];
                                        insertedAssignments.forEach((asgn, i) => {
                                                const templateAssignmentId =
                                                        newAssignmentTemplateIds[i];
                                                const relatedDutyBlocks = allTemplateDutyBlocks.filter(
                                                        (d) =>
                                                                d.templateAssignmentId === templateAssignmentId,
                                                );
                                                for (const tdb of relatedDutyBlocks) {
                                                        dutyBlocksToInsert.push({
                                                                tenantId,
                                                                branchId,
                                                                date: asgn.shiftDate,
                                                                employeeId: asgn.employeeId!,
                                                                assignmentId: asgn.id,
                                                                dutyTypeId: tdb.dutyTypeId,
                                                                dutyName: tdb.dutyName,
                                                                startTime: tdb.startTime,
                                                                endTime: tdb.endTime,
                                                                notes: tdb.notes,
                                                                createdBy: userId,
                                                        });
                                                }
                                        });
                                        if (dutyBlocksToInsert.length > 0) {
                                                const newBlocks = await db.insert(dutyBlocks).values(scheduleOwnedValues(dutyBlocksToInsert, requestedTenantId)).returning();
                                                noteScheduleWrites(writes, "created", "dutyBlocks", newBlocks);
                                        }
                                }
                        }
                }

                // Apply time-off from template
                const templateTimeOffEntries = await db
                        .select()
                        .from(scheduleTemplateTimeOff)
                        .where(and(eq(scheduleTemplateTimeOff.templateId, templateId), scheduleParkPredicate("schedule_template_time_off", requestedTenantId)));

                let timeOffApplied = 0;
                if (templateTimeOffEntries.length > 0) {
                        const targetWeekStart = new Date(weekStartDate + "T00:00:00Z");

                        // Check existing time-off for target week to avoid duplicates
                        const targetWeekEnd = new Date(targetWeekStart);
                        targetWeekEnd.setDate(targetWeekEnd.getDate() + 6);
                        const existingTimeOff = await db
                                .select()
                                .from(employeeTimeOff)
                                .where(
                                        and(and(
                                                eq(employeeTimeOff.branchId, branchId),
                                                gte(employeeTimeOff.startDate, new Date(weekStartDate)),
                                                sql`${employeeTimeOff.startDate} <= ${targetWeekEnd.toISOString().split("T")[0]}::date`,
                                        ), scheduleParkPredicate("employee_time_off", requestedTenantId)),
                                );

                        const existingTimeOffKeys = new Set(
                                existingTimeOff.map((t) => {
                                        const d = new Date(t.startDate);
                                        return `${d.toISOString().split("T")[0]}|${t.employeeId}`;
                                }),
                        );

                        const newTimeOff: InsertEmployeeTimeOff[] = [];
                        for (const tt of templateTimeOffEntries) {
                                const targetDate = new Date(targetWeekStart);
                                targetDate.setDate(targetDate.getDate() + tt.dayOfWeek);
                                const dateStr = targetDate.toISOString().split("T")[0];

                                const key = `${dateStr}|${tt.employeeId}`;
                                if (existingTimeOffKeys.has(key)) continue;

                                newTimeOff.push({
                                        tenantId,
                                        branchId,
                                        employeeId: tt.employeeId,
                                        startDate: new Date(dateStr),
                                        endDate: new Date(dateStr),
                                        type: tt.type || "CHANGE_DAY_OFF",
                                        createdBy: userId,
                                });
                        }

                        if (newTimeOff.length > 0) {
                                const insertedTimeOff = await db.insert(employeeTimeOff).values(scheduleOwnedValues(newTimeOff, requestedTenantId)).returning();
                                timeOffApplied = newTimeOff.length;
                                noteScheduleWrites(writes, "created", "timeOff", insertedTimeOff);
                        }
                }

                return { rowsAdded, rowsSkipped, assignmentsApplied, timeOffApplied };
        }

        async getOpenScheduleShiftsSoon(
                branchId: string,
                hoursAhead: number,
        ): Promise<
                {
                        shiftRowId: string;
                        shiftDate: string;
                        startTime: string;
                        endTime: string;
                        departmentName: string | null;
                }[]
        > {
                const now = new Date();
                const futureDate = new Date(
                        now.getTime() + hoursAhead * 60 * 60 * 1000,
                );
                const todayStr = now.toISOString().split("T")[0];
                const futureDateStr = futureDate.toISOString().split("T")[0];

                // Get all active shift rows for this branch in the date window
                const shiftRows = await db
                        .select({
                                id: scheduleShiftRows.id,
                                startTime: scheduleShiftRows.startTime,
                                endTime: scheduleShiftRows.endTime,
                                departmentId: scheduleShiftRows.departmentId,
                        })
                        .from(scheduleShiftRows)
                        .where(
                                and(
                                        eq(scheduleShiftRows.branchId, branchId),
                                        or(
                                                isNull(scheduleShiftRows.activeFromDate),
                                                sql`${scheduleShiftRows.activeFromDate} <= ${futureDateStr}::date`,
                                        ),
                                        or(
                                                isNull(scheduleShiftRows.activeUntilDate),
                                                sql`${scheduleShiftRows.activeUntilDate} >= ${todayStr}::date`,
                                        ),
                                ),
                        );

                const result: {
                        shiftRowId: string;
                        shiftDate: string;
                        startTime: string;
                        endTime: string;
                        departmentName: string | null;
                }[] = [];

                // Check each day in the window for each shift row
                const currentDate = new Date(todayStr);
                const endDate = new Date(futureDateStr);

                for (const row of shiftRows) {
                        const d = new Date(currentDate);
                        while (d <= endDate) {
                                const shiftDateStr = d.toISOString().split("T")[0];

                                const [hours, minutes] = row.startTime.split(":").map(Number);
                                const shiftStartDatetime = new Date(d);
                                shiftStartDatetime.setHours(hours, minutes, 0, 0);

                                const hoursUntil =
                                        (shiftStartDatetime.getTime() - now.getTime()) /
                                        (1000 * 60 * 60);
                                if (hoursUntil >= 0 && hoursUntil <= hoursAhead) {
                                        const assignments = await db
                                                .select()
                                                .from(scheduleAssignments)
                                                .where(
                                                        and(
                                                                eq(scheduleAssignments.shiftRowId, row.id),
                                                                eq(scheduleAssignments.shiftDate, shiftDateStr),
                                                        ),
                                                );

                                        if (assignments.length === 0) {
                                                const [dept] = await db
                                                        .select()
                                                        .from(departments)
                                                        .where(eq(departments.id, row.departmentId));
                                                result.push({
                                                        shiftRowId: row.id,
                                                        shiftDate: shiftDateStr,
                                                        startTime: row.startTime,
                                                        endTime: row.endTime,
                                                        departmentName: dept?.name || null,
                                                });
                                        }
                                }
                                d.setDate(d.getDate() + 1);
                        }
                }

                return result;
        }

        // ============================================
        // BRANCH EVENTS
        // ============================================

        async getBranchEvents(
                branchId: string,
                startDate: Date,
                endDate: Date,
        ): Promise<BranchEvent[]> {
                // Get events that overlap with the date range
                // An event overlaps if: event.startTime < endDate AND event.endTime > startDate
                return await db
                        .select()
                        .from(branchEvents)
                        .where(
                                and(
                                        eq(branchEvents.branchId, branchId),
                                        lt(branchEvents.startTime, endDate),
                                        gt(branchEvents.endTime, startDate),
                                ),
                        )
                        .orderBy(branchEvents.startTime);
        }

        async getBranchEvent(id: string): Promise<BranchEvent | undefined> {
                const [event] = await db
                        .select()
                        .from(branchEvents)
                        .where(eq(branchEvents.id, id));
                return event || undefined;
        }

        async createBranchEvent(event: InsertBranchEvent): Promise<BranchEvent> {
                const [created] = await db
                        .insert(branchEvents)
                        .values(event)
                        .returning();
                return created;
        }

        async updateBranchEvent(
                id: string,
                event: Partial<InsertBranchEvent>,
        ): Promise<BranchEvent> {
                const [updated] = await db
                        .update(branchEvents)
                        .set({ ...event, updatedAt: new Date() })
                        .where(eq(branchEvents.id, id))
                        .returning();
                return updated;
        }

        async deleteBranchEvent(id: string): Promise<void> {
                await db.delete(branchEvents).where(eq(branchEvents.id, id));
        }

        async getStudioEvents(options: {
                tenantId: string;
                branchId?: string;
                range?: "upcoming" | "today" | "past" | "all";
                includeArchived?: boolean;
        }): Promise<Event[]> {
                const { tenantId, branchId, range, includeArchived = false } = options;
                const today = new Intl.DateTimeFormat("sv-SE", {
                        timeZone: "Asia/Bangkok",
                }).format(new Date());

                const conditions = [eq(coreEvents.tenantId, tenantId)];

                if (branchId) {
                        conditions.push(eq(coreEvents.branchId, branchId));
                }

                if (!includeArchived) {
                        conditions.push(eq(coreEvents.isArchived, false));
                }

                if (range === "today") {
                        conditions.push(eq(coreEvents.eventDate, today));
                } else if (range === "upcoming") {
                        conditions.push(gte(coreEvents.eventDate, today));
                } else if (range === "past") {
                        conditions.push(lt(coreEvents.eventDate, today));
                }
                // range === "all" or undefined: no date filter

                return db
                        .select()
                        .from(coreEvents)
                        .where(and(...conditions))
                        .orderBy(coreEvents.eventDate, coreEvents.startTime);
        }

        async getStudioEvent(id: string): Promise<Event | undefined> {
                const [event] = await db
                        .select()
                        .from(coreEvents)
                        .where(eq(coreEvents.id, id));
                return event;
        }

        async createStudioEvent(event: InsertEvent, hosts?: BeoHostPerson[]): Promise<Event> {
                return db.transaction(async tx => {
                        const [created] = await tx.insert(coreEvents).values(event).returning();
                        if (hosts?.length) await writeBeoHosts(tx, created.id, {}, { activity: hosts });
                        return created;
                });
        }

        async updateStudioEvent(id: string, event: Partial<InsertEvent>, hosts?: BeoHostPerson[]): Promise<Event> {
                return db.transaction(async tx => {
                        const [updated] = await tx.update(coreEvents)
                                .set({ ...event, updatedAt: new Date() }).where(eq(coreEvents.id, id)).returning();
                        if (updated && hosts !== undefined) await writeBeoHosts(tx, id, {}, { activity: hosts });
                        return updated;
                });
        }

        async deleteStudioEvent(id: string): Promise<void> {
                await db.delete(coreEvents).where(eq(coreEvents.id, id));
        }

        // Event Tasks
        async getTasksByEventId(eventId: string): Promise<any[]> {
                return db
                        .select()
                        .from(tasks)
                        .where(eq(tasks.eventId, eventId))
                        .orderBy(tasks.dueAt);
        }

        async createEventTask(task: {
                tenantId: string;
                branchId: string;
                eventId: string;
                title: string;
                description?: string | null;
                dueAt: Date;
                departmentId?: string | null;
                requiresPhotoEvidence?: boolean;
                requiresResponses?: boolean;
                createdBy?: string;
        }): Promise<any> {
                const [created] = await db
                        .insert(tasks)
                        .values({
                                tenantId: task.tenantId,
                                branchId: task.branchId,
                                eventId: task.eventId,
                                title: task.title,
                                description: task.description,
                                dueAt: task.dueAt,
                                departmentId: task.departmentId,
                                requiresPhotoEvidence: task.requiresPhotoEvidence ?? false,
                                requiresResponses: task.requiresResponses ?? false,
                                createdBy: task.createdBy,
                                recurrence: "once",
                                status: "pending",
                        })
                        .returning();
                return created;
        }

        // Studio Event Details (for one-off events)
        async getStudioEventDetails(
                eventId: string,
        ): Promise<StudioEventDetails | undefined> {
                const [details] = await db
                        .select()
                        .from(studioEventDetails)
                        .where(eq(studioEventDetails.eventId, eventId));
                return details;
        }

        async createStudioEventDetails(
                details: InsertStudioEventDetails,
        ): Promise<StudioEventDetails> {
                const [created] = await db
                        .insert(studioEventDetails)
                        .values(details)
                        .returning();
                return created;
        }

        async updateStudioEventDetails(
                eventId: string,
                details: Partial<InsertStudioEventDetails>,
        ): Promise<StudioEventDetails> {
                const [updated] = await db
                        .update(studioEventDetails)
                        .set({ ...details, updatedAt: new Date() })
                        .where(eq(studioEventDetails.eventId, eventId))
                        .returning();
                return updated;
        }

        // Studio Event Tasks (simple task list for one-off events)
        async getStudioEventTasks(
                eventId: string,
        ): Promise<(StudioEventTask & { completedByName?: string | null })[]> {
                const results = await db
                        .select({
                                task: studioEventTasks,
                                completedByFullName: users.fullName,
                                completedByNickname: employees.nickname,
                        })
                        .from(studioEventTasks)
                        .leftJoin(users, eq(studioEventTasks.completedByUserId, users.id))
                        .leftJoin(employees, eq(employees.userId, users.id))
                        .where(eq(studioEventTasks.eventId, eventId))
                        .orderBy(studioEventTasks.displayOrder);

                return results.map((r) => ({
                        ...r.task,
                        completedByName: r.completedByNickname || r.completedByFullName,
                }));
        }

        async createStudioEventTask(
                task: InsertStudioEventTask,
        ): Promise<StudioEventTask> {
                const [created] = await db
                        .insert(studioEventTasks)
                        .values(task)
                        .returning();
                return created;
        }

        async updateStudioEventTask(
                id: string,
                task: Partial<InsertStudioEventTask>,
        ): Promise<StudioEventTask> {
                const [updated] = await db
                        .update(studioEventTasks)
                        .set({ ...task, updatedAt: new Date() })
                        .where(eq(studioEventTasks.id, id))
                        .returning();
                return updated;
        }

        async deleteStudioEventTask(id: string): Promise<void> {
                await db.delete(studioEventTasks).where(eq(studioEventTasks.id, id));
        }

        // Studio Event Info Blocks
        async getStudioEventInfoBlocks(
                eventId: string,
        ): Promise<StudioEventInfoBlock[]> {
                return db
                        .select()
                        .from(studioEventInfoBlocks)
                        .where(eq(studioEventInfoBlocks.eventId, eventId))
                        .orderBy(studioEventInfoBlocks.displayOrder);
        }

        async createStudioEventInfoBlock(
                block: InsertStudioEventInfoBlock,
        ): Promise<StudioEventInfoBlock> {
                const [created] = await db
                        .insert(studioEventInfoBlocks)
                        .values(block)
                        .returning();
                return created;
        }

        async updateStudioEventInfoBlock(
                id: string,
                block: Partial<InsertStudioEventInfoBlock>,
        ): Promise<StudioEventInfoBlock> {
                const [updated] = await db
                        .update(studioEventInfoBlocks)
                        .set({ ...block, updatedAt: new Date() })
                        .where(eq(studioEventInfoBlocks.id, id))
                        .returning();
                return updated;
        }

        async deleteStudioEventInfoBlock(id: string): Promise<void> {
                await db
                        .delete(studioEventInfoBlocks)
                        .where(eq(studioEventInfoBlocks.id, id));
        }

        async getStudioEventTasksForDate(
                date: string,
                branchId?: string,
        ): Promise<StudioEventTaskForToday[]> {
                // Get incomplete studio event tasks for events happening on the specified date
                const conditions = [
                        eq(coreEvents.eventDate, date),
                        eq(coreEvents.eventType, "studio_event"),
                        eq(studioEventTasks.completed, false),
                ];
                if (branchId) {
                        conditions.push(eq(coreEvents.branchId, branchId));
                }

                const results = await db
                        .select({
                                id: studioEventTasks.id,
                                eventId: studioEventTasks.eventId,
                                title: studioEventTasks.title,
                                description: studioEventTasks.description,
                                dueTime: studioEventTasks.dueTime,
                                departmentId: studioEventTasks.departmentId,
                                requiresPhotoEvidence: studioEventTasks.requiresPhotoEvidence,
                                requiresQuestionsAnswered:
                                        studioEventTasks.requiresQuestionsAnswered,
                                completed: studioEventTasks.completed,
                                displayOrder: studioEventTasks.displayOrder,
                                eventTitle: coreEvents.title,
                                eventStartTime: coreEvents.startTime,
                        })
                        .from(studioEventTasks)
                        .innerJoin(coreEvents, eq(studioEventTasks.eventId, coreEvents.id))
                        .where(and(...conditions))
                        .orderBy(studioEventTasks.dueTime, studioEventTasks.displayOrder);

                return results;
        }

        // Studio Event Bookings
        async getStudioEventBookings(
                eventId: string,
        ): Promise<StudioEventBooking[]> {
                return db
                        .select()
                        .from(studioEventBookings)
                        .where(eq(studioEventBookings.eventId, eventId))
                        .orderBy(studioEventBookings.displayOrder);
        }

        async getStudioEventBooking(
                id: string,
        ): Promise<StudioEventBooking | undefined> {
                const [booking] = await db
                        .select()
                        .from(studioEventBookings)
                        .where(eq(studioEventBookings.id, id));
                return booking;
        }

        async createStudioEventBooking(
                booking: InsertStudioEventBooking,
        ): Promise<StudioEventBooking> {
                const [created] = await db
                        .insert(studioEventBookings)
                        .values(booking)
                        .returning();
                return created;
        }

        async updateStudioEventBooking(
                id: string,
                booking: Partial<InsertStudioEventBooking>,
        ): Promise<StudioEventBooking | "payment_method_required" | "not_found"> {
                return db.transaction(async tx => {
                        if ("amountPaid" in booking || "paymentMethod" in booking) {
                                const [previous] = await tx.select().from(studioEventBookings)
                                        .where(eq(studioEventBookings.id, id)).for("update");
                                if (!previous) return "not_found";
                                const method = "paymentMethod" in booking ? booking.paymentMethod : previous.paymentMethod;
                                if (Number(booking.amountPaid ?? previous.amountPaid) > 0 && !method) {
                                        return "payment_method_required";
                                }
                        }
                        const [updated] = await tx.update(studioEventBookings)
                                .set({ ...booking, updatedAt: new Date() })
                                .where(eq(studioEventBookings.id, id)).returning();
                        return updated ?? "not_found";
                });
        }

        async deleteStudioEventBooking(id: string): Promise<void> {
                await db
                        .delete(studioEventBookings)
                        .where(eq(studioEventBookings.id, id));
        }

        // Studio Event Form Schema
        async getStudioEventFormSchema(
                eventId: string,
        ): Promise<StudioEventFormSchema | undefined> {
                const [schema] = await db
                        .select()
                        .from(studioEventFormSchema)
                        .where(eq(studioEventFormSchema.eventId, eventId));
                return schema;
        }

        async createStudioEventFormSchema(
                schema: InsertStudioEventFormSchema,
        ): Promise<StudioEventFormSchema> {
                const [created] = await db
                        .insert(studioEventFormSchema)
                        .values(schema)
                        .returning();
                return created;
        }

        async updateStudioEventFormSchema(
                eventId: string,
                schema: Partial<InsertStudioEventFormSchema>,
        ): Promise<StudioEventFormSchema> {
                const [updated] = await db
                        .update(studioEventFormSchema)
                        .set({ ...schema, updatedAt: new Date() })
                        .where(eq(studioEventFormSchema.eventId, eventId))
                        .returning();
                return updated;
        }

        // SOP Articles (franchise-ready scoping)
        async getSopArticles(
                tenantId: string,
                activeBranchId?: string | null,
                filters?: { status?: string },
        ): Promise<SopArticle[]> {
                const conditions = [eq(sopArticles.tenantId, tenantId)];

                // Filter by status if provided (for ASK OTO security - only show published SOPs)
                if (filters?.status) {
                        conditions.push(eq(sopArticles.status, filters.status as any));
                }

                const articles = await db
                        .select()
                        .from(sopArticles)
                        .where(and(...conditions))
                        .orderBy(sopArticles.title);

                // Filter by scope: include GLOBAL or if activeBranchId is in branchIds
                if (activeBranchId) {
                        return articles.filter(
                                (article) =>
                                        article.scope === "GLOBAL" ||
                                        (article.branchIds &&
                                                article.branchIds.includes(activeBranchId)),
                        );
                }
                // If no activeBranchId (admin viewing all), return all articles
                return articles;
        }

        async getSopArticle(id: string): Promise<SopArticle | undefined> {
                const [article] = await db
                        .select()
                        .from(sopArticles)
                        .where(eq(sopArticles.id, id));
                return article;
        }

        async createSopArticle(article: InsertSopArticle): Promise<SopArticle> {
                const [created] = await db
                        .insert(sopArticles)
                        .values(article)
                        .returning();
                return created;
        }

        async updateSopArticle(
                id: string,
                article: Partial<InsertSopArticle>,
        ): Promise<SopArticle> {
                const [updated] = await db
                        .update(sopArticles)
                        .set({ ...article, lastUpdated: new Date() })
                        .where(eq(sopArticles.id, id))
                        .returning();
                return updated;
        }

        async deleteSopArticle(id: string): Promise<void> {
                await db.delete(sopArticles).where(eq(sopArticles.id, id));
        }

        // Knowledge Base Articles
        async getKbArticles(
                tenantId: string,
                filters?: {
                        status?: string;
                        type?: string;
                        branchId?: string;
                        search?: string;
                        allowedBranchIds?: string[];
                },
        ): Promise<KbArticle[]> {
                const conditions = [eq(kbArticles.tenantId, tenantId)];

                if (filters?.status) {
                        conditions.push(eq(kbArticles.status, filters.status as any));
                }
                if (filters?.type) {
                        conditions.push(eq(kbArticles.type, filters.type as any));
                }
                if (filters?.search) {
                        conditions.push(ilike(kbArticles.title, `%${filters.search}%`));
                }

                const articles = await db
                        .select()
                        .from(kbArticles)
                        .where(and(...conditions))
                        .orderBy(desc(kbArticles.updatedAt));

                // Apply branch scoping filters
                let filteredArticles = articles;

                // If specific branchId is requested, filter by that branch
                if (filters?.branchId) {
                        filteredArticles = filteredArticles.filter(
                                (article) =>
                                        article.branchScope === "ALL" ||
                                        (article.branchIds &&
                                                article.branchIds.includes(filters.branchId!)),
                        );
                }

                // If allowedBranchIds is provided (non-admin user), enforce branch scoping
                if (filters?.allowedBranchIds) {
                        filteredArticles = filteredArticles.filter((article) => {
                                // ALL-scoped articles are visible to all users
                                if (article.branchScope === "ALL") return true;

                                // BRANCHES-scoped articles require intersection with user's branches
                                if (article.branchScope === "SELECTED") {
                                        if (!article.branchIds || article.branchIds.length === 0)
                                                return false;
                                        return article.branchIds.some((bid) =>
                                                filters.allowedBranchIds!.includes(bid),
                                        );
                                }

                                return false;
                        });
                }

                return filteredArticles;
        }

        async getKbArticle(id: string): Promise<KbArticle | undefined> {
                const [article] = await db
                        .select()
                        .from(kbArticles)
                        .where(eq(kbArticles.id, id));
                return article;
        }

        async createKbArticle(article: InsertKbArticle): Promise<KbArticle> {
                const [created] = await db
                        .insert(kbArticles)
                        .values({
                                ...article,
                                createdAt: new Date(),
                                updatedAt: new Date(),
                        })
                        .returning();
                return created;
        }

        async updateKbArticle(
                id: string,
                article: Partial<InsertKbArticle>,
        ): Promise<KbArticle> {
                const [updated] = await db
                        .update(kbArticles)
                        .set({ ...article, updatedAt: new Date() })
                        .where(eq(kbArticles.id, id))
                        .returning();
                return updated;
        }

        async deleteKbArticle(id: string): Promise<void> {
                await db.delete(kbArticles).where(eq(kbArticles.id, id));
        }

        async publishKbArticle(
                id: string,
                userId: string,
                userName: string,
                changeNotes?: string,
        ): Promise<KbArticle> {
                const article = await this.getKbArticle(id);
                if (!article) throw new Error("Article not found");

                const newVersion = article.version + 1;
                const now = new Date();

                // Create version snapshot
                await db.insert(kbArticleVersions).values({
                        articleId: id,
                        tenantId: article.tenantId,
                        version: newVersion,
                        title: article.title,
                        type: article.type,
                        content: article.content,
                        quickAnswer: article.quickAnswer,
                        departments: article.departments,
                        roles: article.roles,
                        tags: article.tags,
                        branchScope: article.branchScope,
                        branchIds: article.branchIds,
                        publishedBy: userId,
                        publishedByName: userName,
                        changeNotes: changeNotes || null,
                });

                // Update article status to published
                const [updated] = await db
                        .update(kbArticles)
                        .set({
                                status: "published",
                                version: newVersion,
                                publishedAt: now,
                                updatedAt: now,
                                embeddingStatus: "pending",
                        })
                        .where(eq(kbArticles.id, id))
                        .returning();

                return updated;
        }

        async archiveKbArticle(id: string): Promise<KbArticle> {
                const [updated] = await db
                        .update(kbArticles)
                        .set({
                                status: "archived",
                                archivedAt: new Date(),
                                updatedAt: new Date(),
                        })
                        .where(eq(kbArticles.id, id))
                        .returning();
                return updated;
        }

        async getKbArticleVersions(articleId: string): Promise<KbArticleVersion[]> {
                return db
                        .select()
                        .from(kbArticleVersions)
                        .where(eq(kbArticleVersions.articleId, articleId))
                        .orderBy(desc(kbArticleVersions.version));
        }

        // Knowledge Files (PDFs, images for RAG)
        async getKnowledgeFiles(
                tenantId: string,
                filters?: {
                        branchId?: string;
                        fileType?: string;
                        indexStatus?: string;
                        isActive?: boolean;
                },
        ): Promise<KnowledgeFile[]> {
                const conditions = [eq(knowledgeFiles.tenantId, tenantId)];

                if (filters?.branchId) {
                        conditions.push(eq(knowledgeFiles.branchId, filters.branchId));
                }
                if (filters?.fileType) {
                        conditions.push(
                                eq(knowledgeFiles.fileType, filters.fileType as any),
                        );
                }
                if (filters?.indexStatus) {
                        conditions.push(
                                eq(knowledgeFiles.indexStatus, filters.indexStatus as any),
                        );
                }
                if (filters?.isActive !== undefined) {
                        conditions.push(eq(knowledgeFiles.isActive, filters.isActive));
                }

                return db
                        .select()
                        .from(knowledgeFiles)
                        .where(and(...conditions))
                        .orderBy(desc(knowledgeFiles.createdAt));
        }

        async getKnowledgeFile(id: string): Promise<KnowledgeFile | undefined> {
                const [file] = await db
                        .select()
                        .from(knowledgeFiles)
                        .where(eq(knowledgeFiles.id, id));
                return file;
        }

        async createKnowledgeFile(
                file: InsertKnowledgeFile,
        ): Promise<KnowledgeFile> {
                const [created] = await db
                        .insert(knowledgeFiles)
                        .values(file)
                        .returning();
                return created;
        }

        async updateKnowledgeFile(
                id: string,
                file: Partial<InsertKnowledgeFile>,
        ): Promise<KnowledgeFile> {
                const [updated] = await db
                        .update(knowledgeFiles)
                        .set({ ...file, updatedAt: new Date() })
                        .where(eq(knowledgeFiles.id, id))
                        .returning();
                return updated;
        }

        async deleteKnowledgeFile(id: string): Promise<void> {
                await db.delete(knowledgeFiles).where(eq(knowledgeFiles.id, id));
        }

        // Knowledge Chunks (text chunks from PDFs for RAG)
        async getKnowledgeChunks(fileId: string): Promise<KnowledgeChunk[]> {
                return db
                        .select()
                        .from(knowledgeChunks)
                        .where(eq(knowledgeChunks.fileId, fileId))
                        .orderBy(knowledgeChunks.chunkIndex);
        }

        async getKnowledgeChunksByTenant(
                tenantId: string,
        ): Promise<KnowledgeChunk[]> {
                return db
                        .select()
                        .from(knowledgeChunks)
                        .where(eq(knowledgeChunks.tenantId, tenantId));
        }

        async createKnowledgeChunk(
                chunk: InsertKnowledgeChunk,
        ): Promise<KnowledgeChunk> {
                const [created] = await db
                        .insert(knowledgeChunks)
                        .values(chunk)
                        .returning();
                return created;
        }

        async deleteKnowledgeChunksForFile(fileId: string): Promise<void> {
                await db
                        .delete(knowledgeChunks)
                        .where(eq(knowledgeChunks.fileId, fileId));
        }

        // Ask OTO Threads and Messages
        async getAskOtoThreads(
                userId: string,
                tenantId: string,
        ): Promise<AskOtoThread[]> {
                return db
                        .select()
                        .from(askOtoThreads)
                        .where(
                                and(
                                        eq(askOtoThreads.userId, userId),
                                        eq(askOtoThreads.tenantId, tenantId),
                                ),
                        )
                        .orderBy(desc(askOtoThreads.updatedAt));
        }

        async getAskOtoThread(id: string): Promise<AskOtoThread | undefined> {
                const [thread] = await db
                        .select()
                        .from(askOtoThreads)
                        .where(eq(askOtoThreads.id, id));
                return thread;
        }

        async createAskOtoThread(
                thread: InsertAskOtoThread,
        ): Promise<AskOtoThread> {
                const [created] = await db
                        .insert(askOtoThreads)
                        .values(thread)
                        .returning();
                return created;
        }

        async updateAskOtoThread(
                id: string,
                thread: Partial<InsertAskOtoThread>,
        ): Promise<AskOtoThread> {
                const [updated] = await db
                        .update(askOtoThreads)
                        .set({ ...thread, updatedAt: new Date() })
                        .where(eq(askOtoThreads.id, id))
                        .returning();
                return updated;
        }

        async getAskOtoMessages(threadId: string): Promise<AskOtoMessage[]> {
                return db
                        .select()
                        .from(askOtoMessages)
                        .where(eq(askOtoMessages.threadId, threadId))
                        .orderBy(askOtoMessages.createdAt);
        }

        async createAskOtoMessage(
                message: InsertAskOtoMessage,
        ): Promise<AskOtoMessage> {
                const [created] = await db
                        .insert(askOtoMessages)
                        .values(message)
                        .returning();
                return created;
        }

        // Fix Reports (camera-first quick reporting)
        async getFixReports(
                tenantId: string,
                filters?: {
                        branchId?: string;
                        /** SCRUM-657: only these branches (none = no rows). */
                        branchIds?: string[];
                        status?: string;
                        reportedBy?: string;
                        priority?: string;
                        locationId?: string;
                        fromDate?: Date;
                        toDate?: Date;
                        completedFrom?: Date;
                        completedTo?: Date;
                },
        ): Promise<FixReport[]> {
                const conditions = [eq(fixReports.tenantId, tenantId), isNull(fixReports.archivedAt)];

                if (filters?.branchId) {
                        conditions.push(eq(fixReports.branchId, filters.branchId));
                }
                if (filters?.branchIds) {
                        conditions.push(filters.branchIds.length ? inArray(fixReports.branchId, filters.branchIds) : sql`false`);
                }
                if (filters?.status) {
                        conditions.push(inArray(fixReports.status, resolveFixReportStatusFilter(filters.status) as any));
                }
                if (filters?.reportedBy) {
                        conditions.push(eq(fixReports.reportedBy, filters.reportedBy));
                }
                if (filters?.priority) {
                        conditions.push(eq(fixReports.priority, filters.priority as any));
                }
                if (filters?.locationId) {
                        conditions.push(eq(fixReports.locationId, filters.locationId));
                }
                if (filters?.fromDate) {
                        conditions.push(gte(fixReports.createdAt, filters.fromDate));
                }
                if (filters?.toDate) {
                        conditions.push(lte(fixReports.createdAt, filters.toDate));
                }
                if (filters?.completedFrom) {
                        conditions.push(gte(sql`COALESCE(${fixReports.closedAt}, ${fixReports.updatedAt})`, filters.completedFrom));
                }
                if (filters?.completedTo) {
                        conditions.push(lte(sql`COALESCE(${fixReports.closedAt}, ${fixReports.updatedAt})`, filters.completedTo));
                }

                const isCompletedView = filters?.status === 'completed';
                return db
                        .select()
                        .from(fixReports)
                        .where(and(...conditions))
                        .orderBy(
                                ...(isCompletedView
                                        ? [sql`COALESCE(${fixReports.closedAt}, ${fixReports.updatedAt}) DESC`]
                                        : [
                                                sql`CASE ${fixReports.priority} WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 WHEN 'low' THEN 3 ELSE 4 END`,
                                                desc(fixReports.createdAt),
                                          ]),
                        );
        }

        // A deleted report (SCRUM-641) is not there for anything that reads it.
        async getFixReport(id: string): Promise<FixReport | undefined> {
                const [report] = await db
                        .select()
                        .from(fixReports)
                        .where(and(eq(fixReports.id, id), isNull(fixReports.archivedAt)));
                return report;
        }

        async getFixReportWithDetails(
                id: string,
        ): Promise<
                | {
                                report: FixReport;
                                comments: FixComment[];
                                location?: { id: string; name: string };
                  }
                | undefined
        > {
                const [report] = await db
                        .select()
                        .from(fixReports)
                        .where(and(eq(fixReports.id, id), isNull(fixReports.archivedAt)));

                if (!report) return undefined;

                const comments = await db
                        .select()
                        .from(fixComments)
                        .where(eq(fixComments.fixId, id))
                        .orderBy(fixComments.createdAt);

                let location: { id: string; name: string } | undefined;
                if (report.locationId) {
                        const [loc] = await db
                                .select({ id: locations.id, name: locations.name })
                                .from(locations)
                                .where(eq(locations.id, report.locationId));
                        location = loc;
                }

                return { report, comments, location };
        }

        async createFixReport(report: InsertFixReport): Promise<FixReport> {
                const [created] = await db
                        .insert(fixReports)
                        .values(report)
                        .returning();
                return created;
        }

        async updateFixReport(
                id: string,
                report: Partial<InsertFixReport>,
        ): Promise<FixReport> {
                const [updated] = await db
                        .update(fixReports)
                        .set({ ...report, updatedAt: new Date() })
                        .where(eq(fixReports.id, id))
                        .returning();
                return updated;
        }

        // Get fix reports for specific branches (used by supplier portal)
        async getFixReportsForBranches(
                tenantId: string,
                branchIds: string[],
        ): Promise<FixReport[]> {
                if (branchIds.length === 0) return [];
                return db
                        .select()
                        .from(fixReports)
                        .where(
                                and(
                                        eq(fixReports.tenantId, tenantId),
                                        inArray(fixReports.branchId, branchIds),
                                        isNull(fixReports.archivedAt),
                                ),
                        )
                        .orderBy(desc(fixReports.createdAt));
        }

        /**
         * Deletes a Fix report from the module (SCRUM-641): the row, its comments
         * and its media stay, and the delete and its activity row commit together.
         * Undefined when it was already deleted, so a repeat writes nothing.
         */
        async archiveFixReport(
                id: string,
                deletedBy: { id: string; name: string },
        ): Promise<FixReport | undefined> {
                return db.transaction(async (tx) => {
                        const now = new Date();
                        const [archived] = await tx
                                .update(fixReports)
                                .set({ archivedAt: now, archivedByUserId: deletedBy.id, updatedAt: now })
                                .where(and(eq(fixReports.id, id), isNull(fixReports.archivedAt)))
                                .returning();
                        if (!archived) return undefined;
                        await this.createActivityLog({
                                tenantId: archived.tenantId,
                                branchId: archived.branchId,
                                activityType: "fix_report_deleted",
                                createdBy: deletedBy.id,
                                summaryText: `Fix report "${archived.title}" deleted by ${deletedBy.name}`,
                                metadataJson: JSON.stringify({
                                        fixReportId: archived.id,
                                        title: archived.title,
                                        status: archived.status,
                                        priority: archived.priority,
                                        reportedBy: archived.reportedBy,
                                        reportedAt: archived.createdAt,
                                }),
                        }, tx);
                        return archived;
                });
        }

        async closeFixReport(
                id: string,
                closedByUserId: string | null,
                closedBySupplierTokenId: string | null,
                doneNote?: string,
        ): Promise<FixReport> {
                const [updated] = await db
                        .update(fixReports)
                        .set({
                                status: "done" as any,
                                closedAt: new Date(),
                                closedByUserId,
                                closedBySupplierTokenId,
                                doneNote,
                                updatedAt: new Date(),
                        })
                        .where(eq(fixReports.id, id))
                        .returning();
                return updated;
        }

        // Fix Comments
        async getFixComments(fixId: string): Promise<FixComment[]> {
                return db
                        .select()
                        .from(fixComments)
                        .where(eq(fixComments.fixId, fixId))
                        .orderBy(fixComments.createdAt);
        }

        async createFixComment(comment: InsertFixComment): Promise<FixComment> {
                const [created] = await db
                        .insert(fixComments)
                        .values(comment)
                        .returning();
                return created;
        }

        // Fix Supplier Tokens (Magic Link)
        async getFixSupplierTokens(tenantId: string): Promise<FixSupplierToken[]> {
                return db
                        .select()
                        .from(fixSupplierTokens)
                        .where(eq(fixSupplierTokens.tenantId, tenantId))
                        .orderBy(desc(fixSupplierTokens.createdAt));
        }

        async getFixSupplierToken(
                id: string,
        ): Promise<FixSupplierToken | undefined> {
                const [token] = await db
                        .select()
                        .from(fixSupplierTokens)
                        .where(eq(fixSupplierTokens.id, id));
                return token;
        }

        async getFixSupplierTokenByHash(
                tokenHash: string,
        ): Promise<FixSupplierToken | undefined> {
                const [token] = await db
                        .select()
                        .from(fixSupplierTokens)
                        .where(eq(fixSupplierTokens.tokenHash, tokenHash));
                return token;
        }

        async createFixSupplierToken(
                token: InsertFixSupplierToken,
        ): Promise<FixSupplierToken> {
                const [created] = await db
                        .insert(fixSupplierTokens)
                        .values(token)
                        .returning();
                return created;
        }

        async updateFixSupplierToken(
                id: string,
                updates: Partial<InsertFixSupplierToken>,
        ): Promise<FixSupplierToken> {
                const [updated] = await db
                        .update(fixSupplierTokens)
                        .set(updates)
                        .where(eq(fixSupplierTokens.id, id))
                        .returning();
                return updated;
        }

        async updateFixSupplierTokenLastUsed(id: string): Promise<void> {
                await db
                        .update(fixSupplierTokens)
                        .set({ lastUsedAt: new Date() })
                        .where(eq(fixSupplierTokens.id, id));
        }

        async deleteFixSupplierToken(id: string): Promise<void> {
                await db.delete(fixSupplierTokens).where(eq(fixSupplierTokens.id, id));
        }

        // Training Modules (franchise-ready scoping)
        async getTrainingModules(
                tenantId: string,
                activeBranchId?: string | null,
        ): Promise<TrainingModule[]> {
                const modules = await db
                        .select()
                        .from(trainingModules)
                        .where(eq(trainingModules.tenantId, tenantId))
                        .orderBy(trainingModules.orderIndex, trainingModules.title);

                // Filter by scope: include GLOBAL or if activeBranchId is in branchIds
                if (activeBranchId) {
                        return modules.filter(
                                (module) =>
                                        module.scope === "GLOBAL" ||
                                        (module.branchIds &&
                                                module.branchIds.includes(activeBranchId)),
                        );
                }
                // If no activeBranchId (admin viewing all), return all modules
                return modules;
        }

        async getTrainingModule(id: string): Promise<TrainingModule | undefined> {
                const [module] = await db
                        .select()
                        .from(trainingModules)
                        .where(eq(trainingModules.id, id));
                return module;
        }

        async createTrainingModule(
                module: InsertTrainingModule,
        ): Promise<TrainingModule> {
                const [created] = await db
                        .insert(trainingModules)
                        .values(module)
                        .returning();
                return created;
        }

        async updateTrainingModule(
                id: string,
                module: Partial<InsertTrainingModule>,
        ): Promise<TrainingModule> {
                const [updated] = await db
                        .update(trainingModules)
                        .set({ ...module, updatedAt: new Date() })
                        .where(eq(trainingModules.id, id))
                        .returning();
                return updated;
        }

        async deleteTrainingModule(id: string): Promise<void> {
                await db.delete(trainingModules).where(eq(trainingModules.id, id));
        }

        // Checklist Templates
        async getChecklistTemplates(
                tenantId: string,
                branchId: string | null,
        ): Promise<any[]> {
                const conditions = [eq(checklistTemplates.tenantId, tenantId)];
                if (branchId) {
                        conditions.push(
                                or(
                                        eq(checklistTemplates.branchId, branchId),
                                        sql`${checklistTemplates.branchId} IS NULL`,
                                        // Also match if branchIds JSON array contains this branch
                                        sql`${checklistTemplates.branchIds}::jsonb @> ${JSON.stringify([branchId])}::jsonb`,
                                )!,
                        );
                }
                const templates = await db
                        .select()
                        .from(checklistTemplates)
                        .where(and(...conditions))
                        .orderBy(desc(checklistTemplates.createdAt));
                return withChecklistAssignees(templates);
        }

        async getChecklistTemplateWithItems(
                id: string,
                tenantId?: string,
        ): Promise<any | undefined> {
                const conditions = [eq(checklistTemplates.id, id)];
                if (tenantId) {
                        conditions.push(eq(checklistTemplates.tenantId, tenantId));
                }
                const [template] = await db
                        .select()
                        .from(checklistTemplates)
                        .where(and(...conditions));
                if (!template) return undefined;

                const items = await db
                        .select()
                        .from(checklistTemplateItems)
                        .where(eq(checklistTemplateItems.templateId, id))
                        .orderBy(checklistTemplateItems.sortOrder);

                const normalizedItems = template.requiresPhotoEvidence
                        ? items.map((item) => ({
                                ...item,
                                requiresPhoto: true,
                                cameraEnabled: item.cameraEnabled || item.galleryEnabled ? item.cameraEnabled : true,
                        }))
                        : items;

                const [withAssignees] = await withChecklistAssignees([template]);
                return { ...withAssignees, items: normalizedItems };
        }

        async createChecklistTemplate(
                template: {
                        tenantId: string;
                        name: string;
                        description?: string | null;
                        branchId?: string | null;
                        departmentId?: string | null;
                        checklistType?: string;
                        recurrence?: string;
                        scheduledTime?: string | null;
                        checkerRounds?: number | null;
                        scheduleTime1?: string | null;
                        scheduleTime2?: string | null;
                        scheduleTime3?: string | null;
                        scheduleTime4?: string | null;
                        scheduleTime5?: string | null;
                        assignedEmployeeId?: string | null;
                        /** Every employee the template names (SCRUM-658); the column above is set to the first. */
                        assignedEmployeeIds?: string[];
                        assignedRoleId?: string | null;
                        assignedDepartmentId?: string | null;
                        allowedCheckerRoles?: string[];
                        locationId?: string | null;
                        referenceMediaUrls?: string[];
                        weeklyDays?: string[];
                        monthlyDay?: number | null;
                        createdBy?: string;
                },
                items: {
                        title: string;
                        description?: string;
                        requiresNote?: boolean;
                        requiresPhoto?: boolean;
                        cameraEnabled?: boolean;
                        galleryEnabled?: boolean;
                        isCritical?: boolean;
                        linkedToFix?: boolean;
                        referenceMediaUrls?: string[];
                        departmentId?: string;
                        zoneLabel?: string;
                }[],
        ): Promise<any> {
                const [created] = await db
                        .insert(checklistTemplates)
                        .values({
                                tenantId: template.tenantId,
                                name: template.name,
                                description: template.description,
                                branchId: template.branchId,
                                departmentId: template.departmentId,
                                checklistType: (template.checklistType || "operational") as any,
                                recurrence: template.recurrence as any,
                                scheduledTime: template.scheduledTime,
                                checkerRounds: template.checkerRounds,
                                scheduleTime1: template.scheduleTime1,
                                scheduleTime2: template.scheduleTime2,
                                scheduleTime3: template.scheduleTime3,
                                scheduleTime4: template.scheduleTime4,
                                scheduleTime5: template.scheduleTime5,
                                assignedEmployeeId: template.assignedEmployeeIds?.length
                                        ? template.assignedEmployeeIds[0]
                                        : template.assignedEmployeeId,
                                assignedRoleId: template.assignedRoleId,
                                assignedDepartmentId: template.assignedDepartmentId,
                                allowedCheckerRoles: template.allowedCheckerRoles || [],
                                locationId: template.locationId,
                                requiresPhotoEvidence: false,
                                referenceMediaUrls: template.referenceMediaUrls || [],
                                weeklyDays: template.weeklyDays || [],
                                monthlyDay: template.monthlyDay,
                                createdBy: template.createdBy,
                        })
                        .returning();

                const assignees = template.assignedEmployeeIds
                        ?? (template.assignedEmployeeId ? [template.assignedEmployeeId] : []);
                if (assignees.length > 0) {
                        await setChecklistAssignees(template.tenantId, created.id, assignees);
                }

                if (items.length > 0) {
                        await db.insert(checklistTemplateItems).values(
                                items.map((item, index) => ({
                                        tenantId: template.tenantId,
                                        templateId: created.id,
                                        title: item.title,
                                        description: item.description,
                                        requiresNote: item.requiresNote,
                                        requiresPhoto: item.requiresPhoto,
                                         cameraEnabled: item.cameraEnabled ?? true,
                                         galleryEnabled: item.galleryEnabled ?? false,
                                        isCritical: item.isCritical,
                                        linkedToFix: template.checklistType === "checker" ? false : item.linkedToFix === true,
                                        referenceMediaUrls: item.referenceMediaUrls || [],
                                        departmentId: item.departmentId || null,
                                        zoneLabel: item.zoneLabel || null,
                                        sortOrder: index,
                                })),
                        );
                }

                return this.getChecklistTemplateWithItems(created.id);
        }

        // ============================================
        // PAYROLL MODULE IMPLEMENTATIONS
        // ============================================

        // Payroll Periods
        async getPayrollPeriods(operatorId: string): Promise<PayrollPeriod[]> {
                return await db
                        .select()
                        .from(payrollPeriods)
                        .where(eq(payrollPeriods.operatorId, operatorId))
                        .orderBy(desc(payrollPeriods.startDate));
        }

        async getPayrollPeriod(id: string): Promise<PayrollPeriod | undefined> {
                const [period] = await db
                        .select()
                        .from(payrollPeriods)
                        .where(eq(payrollPeriods.id, id));
                return period;
        }

        async getPayrollPeriodWithRuns(
                id: string,
        ): Promise<PayrollPeriodWithRuns | undefined> {
                const period = await this.getPayrollPeriod(id);
                if (!period) return undefined;
                const runs = await this.getPayrollRuns(id);
                const [operator] = await db
                        .select()
                        .from(operators)
                        .where(eq(operators.id, period.operatorId));
                return { ...period, runs, operator };
        }

        async createPayrollPeriod(
                period: InsertPayrollPeriod,
        ): Promise<PayrollPeriod> {
                const [created] = await db
                        .insert(payrollPeriods)
                        .values(period)
                        .returning();
                return created;
        }

        async updatePayrollPeriod(
                id: string,
                period: Partial<InsertPayrollPeriod>,
        ): Promise<PayrollPeriod> {
                const [updated] = await db
                        .update(payrollPeriods)
                        .set({ ...period, updatedAt: new Date() })
                        .where(eq(payrollPeriods.id, id))
                        .returning();
                return updated;
        }

        // Payroll Runs
        async getPayrollRuns(periodId: string): Promise<PayrollRun[]> {
                return await db
                        .select()
                        .from(payrollRuns)
                        .where(eq(payrollRuns.payrollPeriodId, periodId))
                        .orderBy(desc(payrollRuns.runNumber));
        }

        async getPayrollRun(id: string): Promise<PayrollRun | undefined> {
                const [run] = await db
                        .select()
                        .from(payrollRuns)
                        .where(eq(payrollRuns.id, id));
                return run;
        }

        async getPayrollRunWithDetails(
                id: string,
        ): Promise<PayrollRunWithDetails | undefined> {
                const run = await this.getPayrollRun(id);
                if (!run) return undefined;
                const period = await this.getPayrollPeriod(run.payrollPeriodId);
                const summaries = await this.getPayrollEmployeeSummaries(id);
                const exceptions = await this.getPayrollExceptions(id);
                return { ...run, period, summaries, exceptions };
        }

        async createPayrollRun(run: InsertPayrollRun): Promise<PayrollRun> {
                const [created] = await db.insert(payrollRuns).values(run).returning();
                return created;
        }

        async updatePayrollRun(
                id: string,
                run: Partial<InsertPayrollRun>,
        ): Promise<PayrollRun> {
                const [updated] = await db
                        .update(payrollRuns)
                        .set(run)
                        .where(eq(payrollRuns.id, id))
                        .returning();
                return updated;
        }

        // Employee Payroll Profiles
        async getEmployeePayrollProfile(
                employeeId: string,
        ): Promise<EmployeePayrollProfile | undefined> {
                const [profile] = await db
                        .select()
                        .from(employeePayrollProfiles)
                        .where(eq(employeePayrollProfiles.employeeId, employeeId));
                return profile;
        }

        async getEmployeePayrollProfiles(
                operatorId: string,
        ): Promise<EmployeePayrollProfile[]> {
                return await db
                        .select()
                        .from(employeePayrollProfiles)
                        .where(eq(employeePayrollProfiles.operatorId, operatorId));
        }

        async createEmployeePayrollProfile(
                profile: InsertEmployeePayrollProfile,
        ): Promise<EmployeePayrollProfile> {
                const [created] = await db
                        .insert(employeePayrollProfiles)
                        .values(profile)
                        .returning();
                return created;
        }

        async updateEmployeePayrollProfile(
                id: string,
                profile: Partial<InsertEmployeePayrollProfile>,
        ): Promise<EmployeePayrollProfile> {
                const [updated] = await db
                        .update(employeePayrollProfiles)
                        .set({ ...profile, updatedAt: new Date() })
                        .where(eq(employeePayrollProfiles.id, id))
                        .returning();
                return updated;
        }

        // Time Adjustments
        async getTimeAdjustments(
                employeeId: string,
                startDate?: string,
                endDate?: string,
        ): Promise<TimeAdjustment[]> {
                const conditions = [eq(timeAdjustments.employeeId, employeeId)];
                if (startDate)
                        conditions.push(gte(timeAdjustments.workDate, startDate));
                if (endDate) conditions.push(lte(timeAdjustments.workDate, endDate));
                return await db
                        .select()
                        .from(timeAdjustments)
                        .where(and(...conditions))
                        .orderBy(desc(timeAdjustments.workDate));
        }

        async createTimeAdjustment(
                adjustment: InsertTimeAdjustment,
        ): Promise<TimeAdjustment> {
                const [created] = await db
                        .insert(timeAdjustments)
                        .values(adjustment)
                        .returning();
                return created;
        }

        async updateTimeAdjustment(
                id: string,
                adjustment: Partial<InsertTimeAdjustment>,
        ): Promise<TimeAdjustment> {
                const [updated] = await db
                        .update(timeAdjustments)
                        .set(adjustment)
                        .where(eq(timeAdjustments.id, id))
                        .returning();
                return updated;
        }

        // Payroll Day Reconciliations
        async getPayrollDayReconciliations(
                runId: string,
        ): Promise<PayrollDayReconciliation[]> {
                return await db
                        .select()
                        .from(payrollDayReconciliations)
                        .where(eq(payrollDayReconciliations.payrollRunId, runId))
                        .orderBy(payrollDayReconciliations.workDate);
        }

        async createPayrollDayReconciliation(
                reconciliation: InsertPayrollDayReconciliation,
        ): Promise<PayrollDayReconciliation> {
                const [created] = await db
                        .insert(payrollDayReconciliations)
                        .values(reconciliation)
                        .returning();
                return created;
        }

        async deletePayrollDayReconciliationsByRun(runId: string): Promise<void> {
                await db
                        .delete(payrollDayReconciliations)
                        .where(eq(payrollDayReconciliations.payrollRunId, runId));
        }

        // Payroll Exceptions
        async getPayrollExceptions(runId: string): Promise<PayrollException[]> {
                return await db
                        .select()
                        .from(payrollExceptions)
                        .where(eq(payrollExceptions.payrollRunId, runId))
                        .orderBy(payrollExceptions.severity);
        }

        async getPayrollException(
                id: string,
        ): Promise<PayrollExceptionWithDetails | undefined> {
                const [exception] = await db
                        .select()
                        .from(payrollExceptions)
                        .where(eq(payrollExceptions.id, id));
                if (!exception) return undefined;
                const [employee] = await db
                        .select()
                        .from(employees)
                        .where(eq(employees.id, exception.employeeId));
                const branch = exception.branchId
                        ? (
                                        await db
                                                .select()
                                                .from(branches)
                                                .where(eq(branches.id, exception.branchId))
                                )[0]
                        : undefined;
                const approvals = await db
                        .select()
                        .from(payrollExceptionApprovals)
                        .where(eq(payrollExceptionApprovals.payrollExceptionId, id));
                return { ...exception, employee, branch, approvals };
        }

        async createPayrollException(
                exception: InsertPayrollException,
        ): Promise<PayrollException> {
                const [created] = await db
                        .insert(payrollExceptions)
                        .values(exception)
                        .returning();
                return created;
        }

        async updatePayrollException(
                id: string,
                exception: Partial<InsertPayrollException>,
        ): Promise<PayrollException> {
                const [updated] = await db
                        .update(payrollExceptions)
                        .set({ ...exception, updatedAt: new Date() })
                        .where(eq(payrollExceptions.id, id))
                        .returning();
                return updated;
        }

        async deletePayrollExceptionsByRun(runId: string): Promise<void> {
                await db
                        .delete(payrollExceptions)
                        .where(eq(payrollExceptions.payrollRunId, runId));
        }

        // Payroll Exception Approvals
        async createPayrollExceptionApproval(
                approval: InsertPayrollExceptionApproval,
        ): Promise<PayrollExceptionApproval> {
                const [created] = await db
                        .insert(payrollExceptionApprovals)
                        .values(approval)
                        .returning();
                return created;
        }

        // Payroll Line Items
        async getPayrollLineItems(
                runId: string,
                employeeId?: string,
        ): Promise<PayrollLineItem[]> {
                const conditions = [eq(payrollLineItems.payrollRunId, runId)];
                if (employeeId)
                        conditions.push(eq(payrollLineItems.employeeId, employeeId));
                return await db
                        .select()
                        .from(payrollLineItems)
                        .where(and(...conditions))
                        .orderBy(payrollLineItems.lineType, payrollLineItems.code);
        }

        async createPayrollLineItem(
                item: InsertPayrollLineItem,
        ): Promise<PayrollLineItem> {
                const [created] = await db
                        .insert(payrollLineItems)
                        .values(item)
                        .returning();
                return created;
        }

        async deletePayrollLineItemsByRun(runId: string): Promise<void> {
                await db
                        .delete(payrollLineItems)
                        .where(eq(payrollLineItems.payrollRunId, runId));
        }

        // Payroll Employee Summaries
        async getPayrollEmployeeSummaries(
                runId: string,
        ): Promise<PayrollEmployeeSummary[]> {
                return await db
                        .select()
                        .from(payrollEmployeeSummaries)
                        .where(eq(payrollEmployeeSummaries.payrollRunId, runId));
        }

        async getPayrollEmployeeSummary(
                runId: string,
                employeeId: string,
        ): Promise<PayrollEmployeeSummary | undefined> {
                const [summary] = await db
                        .select()
                        .from(payrollEmployeeSummaries)
                        .where(
                                and(
                                        eq(payrollEmployeeSummaries.payrollRunId, runId),
                                        eq(payrollEmployeeSummaries.employeeId, employeeId),
                                ),
                        );
                return summary;
        }

        async getPayrollSummariesByEmployee(
                employeeId: string,
        ): Promise<PayrollEmployeeSummary[]> {
                return await db
                        .select()
                        .from(payrollEmployeeSummaries)
                        .where(eq(payrollEmployeeSummaries.employeeId, employeeId))
                        .orderBy(desc(payrollEmployeeSummaries.createdAt));
        }

        async createPayrollEmployeeSummary(
                summary: InsertPayrollEmployeeSummary,
        ): Promise<PayrollEmployeeSummary> {
                const [created] = await db
                        .insert(payrollEmployeeSummaries)
                        .values(summary)
                        .returning();
                return created;
        }

        async updatePayrollEmployeeSummary(
                id: string,
                summary: Partial<InsertPayrollEmployeeSummary>,
        ): Promise<PayrollEmployeeSummary> {
                const [updated] = await db
                        .update(payrollEmployeeSummaries)
                        .set({ ...summary, updatedAt: new Date() })
                        .where(eq(payrollEmployeeSummaries.id, id))
                        .returning();
                return updated;
        }

        async deletePayrollEmployeeSummariesByRun(runId: string): Promise<void> {
                await db
                        .delete(payrollEmployeeSummaries)
                        .where(eq(payrollEmployeeSummaries.payrollRunId, runId));
        }

        // Payslips
        async getPayslips(employeeId: string): Promise<Payslip[]> {
                return await db
                        .select()
                        .from(payslips)
                        .where(eq(payslips.employeeId, employeeId))
                        .orderBy(desc(payslips.issuedAt));
        }

        async getPayslip(id: string): Promise<Payslip | undefined> {
                const [slip] = await db
                        .select()
                        .from(payslips)
                        .where(eq(payslips.id, id));
                return slip;
        }

        async getPayslipsByRun(runId: string): Promise<Payslip[]> {
                return await db
                        .select()
                        .from(payslips)
                        .where(eq(payslips.payrollRunId, runId));
        }

        async createPayslip(payslip: InsertPayslip): Promise<Payslip> {
                const [created] = await db.insert(payslips).values(payslip).returning();
                return created;
        }

        // Salary Advances
        async getSalaryAdvances(employeeId: string): Promise<SalaryAdvance[]> {
                return await db
                        .select()
                        .from(salaryAdvances)
                        .where(eq(salaryAdvances.employeeId, employeeId))
                        .orderBy(desc(salaryAdvances.issuedDate));
        }

        async getActiveSalaryAdvances(
                employeeId: string,
        ): Promise<SalaryAdvance[]> {
                return await db
                        .select()
                        .from(salaryAdvances)
                        .where(
                                and(
                                        eq(salaryAdvances.employeeId, employeeId),
                                        eq(salaryAdvances.status, "ACTIVE"),
                                ),
                        );
        }

        async getSalaryAdvance(id: string): Promise<SalaryAdvance | undefined> {
                const [advance] = await db
                        .select()
                        .from(salaryAdvances)
                        .where(eq(salaryAdvances.id, id));
                return advance;
        }

        async createSalaryAdvance(
                advance: InsertSalaryAdvance,
        ): Promise<SalaryAdvance> {
                const [created] = await db
                        .insert(salaryAdvances)
                        .values(advance)
                        .returning();
                return created;
        }

        async updateSalaryAdvance(
                id: string,
                advance: Partial<InsertSalaryAdvance>,
        ): Promise<SalaryAdvance> {
                const [updated] = await db
                        .update(salaryAdvances)
                        .set(advance)
                        .where(eq(salaryAdvances.id, id))
                        .returning();
                return updated;
        }

        // Salary Advance Repayments
        async getSalaryAdvanceRepayments(
                advanceId: string,
        ): Promise<SalaryAdvanceRepayment[]> {
                return await db
                        .select()
                        .from(salaryAdvanceRepayments)
                        .where(eq(salaryAdvanceRepayments.salaryAdvanceId, advanceId))
                        .orderBy(salaryAdvanceRepayments.createdAt);
        }

        async createSalaryAdvanceRepayment(
                repayment: InsertSalaryAdvanceRepayment,
        ): Promise<SalaryAdvanceRepayment> {
                const [created] = await db
                        .insert(salaryAdvanceRepayments)
                        .values(repayment)
                        .returning();
                return created;
        }

        // Statutory Rule Sets. Every read here is the OLD engine's and its
        // doors' (SCRUM-567): it sees legacy-v1 rows only, never the company
        // payroll's company-v1 rows, which server/payroll/setup.ts reads.
        async getStatutoryRuleSets(
                countryCode: string,
                tenantId?: string,
        ): Promise<StatutoryRuleSet[]> {
                const conditions = [eq(statutoryRuleSets.countryCode, countryCode), LEGACY_RULE_FORMAT];
                if (tenantId) {
                        conditions.push(eq(statutoryRuleSets.tenantId, tenantId));
                }
                return await db
                        .select()
                        .from(statutoryRuleSets)
                        .where(and(...conditions))
                        .orderBy(desc(statutoryRuleSets.effectiveFrom));
        }

        async getAllStatutoryRuleSets(
                tenantId: string,
                operatorId?: string,
        ): Promise<StatutoryRuleSet[]> {
                const conditions = [eq(statutoryRuleSets.tenantId, tenantId), LEGACY_RULE_FORMAT];
                if (operatorId) {
                        conditions.push(
                                or(
                                        eq(statutoryRuleSets.operatorId, operatorId),
                                        isNull(statutoryRuleSets.operatorId),
                                )!,
                        );
                }
                return await db
                        .select()
                        .from(statutoryRuleSets)
                        .where(and(...conditions))
                        .orderBy(desc(statutoryRuleSets.effectiveFrom));
        }

        async getActiveStatutoryRuleSet(
                countryCode: string,
                asOfDate: string,
                tenantId?: string,
                operatorId?: string,
                branchId?: string,
        ): Promise<StatutoryRuleSet | undefined> {
                const conditions = [
                        eq(statutoryRuleSets.countryCode, countryCode),
                        LEGACY_RULE_FORMAT,
                        eq(statutoryRuleSets.status, "active"),
                        lte(statutoryRuleSets.effectiveFrom, asOfDate),
                        or(
                                isNull(statutoryRuleSets.effectiveTo),
                                gte(statutoryRuleSets.effectiveTo, asOfDate),
                        ),
                ];
                if (tenantId) {
                        conditions.push(eq(statutoryRuleSets.tenantId, tenantId));
                }
                if (branchId) {
                        const [branchRule] = await db
                                .select()
                                .from(statutoryRuleSets)
                                .where(
                                        and(
                                                ...conditions,
                                                eq(statutoryRuleSets.branchId, branchId),
                                        ),
                                )
                                .orderBy(desc(statutoryRuleSets.effectiveFrom))
                                .limit(1);
                        if (branchRule) return branchRule;
                }
                if (operatorId) {
                        const [operatorRule] = await db
                                .select()
                                .from(statutoryRuleSets)
                                .where(
                                        and(
                                                ...conditions,
                                                eq(statutoryRuleSets.operatorId, operatorId),
                                                isNull(statutoryRuleSets.branchId),
                                        ),
                                )
                                .orderBy(desc(statutoryRuleSets.effectiveFrom))
                                .limit(1);
                        if (operatorRule) return operatorRule;
                }
                const [defaultRule] = await db
                        .select()
                        .from(statutoryRuleSets)
                        .where(
                                and(
                                        ...conditions,
                                        isNull(statutoryRuleSets.operatorId),
                                        isNull(statutoryRuleSets.branchId),
                                ),
                        )
                        .orderBy(desc(statutoryRuleSets.effectiveFrom))
                        .limit(1);
                return defaultRule;
        }

        async getStatutoryRuleSetById(
                id: string,
        ): Promise<StatutoryRuleSet | undefined> {
                const [ruleSet] = await db
                        .select()
                        .from(statutoryRuleSets)
                        .where(and(eq(statutoryRuleSets.id, id), LEGACY_RULE_FORMAT));
                return ruleSet;
        }

        async createStatutoryRuleSet(
                ruleSet: InsertStatutoryRuleSet,
        ): Promise<StatutoryRuleSet> {
                const [created] = await db
                        .insert(statutoryRuleSets)
                        .values(ruleSet)
                        .returning();
                return created;
        }

        async updateStatutoryRuleSet(
                id: string,
                updates: Partial<InsertStatutoryRuleSet>,
        ): Promise<StatutoryRuleSet | undefined> {
                const [updated] = await db
                        .update(statutoryRuleSets)
                        .set({ ...updates, updatedAt: new Date() })
                        .where(and(eq(statutoryRuleSets.id, id), LEGACY_RULE_FORMAT))
                        .returning();
                return updated;
        }

        async deleteStatutoryRuleSet(id: string): Promise<void> {
                await db.delete(statutoryRuleSets).where(and(eq(statutoryRuleSets.id, id), LEGACY_RULE_FORMAT));
        }

        // Statutory Calculation Results
        async getStatutoryCalculationResults(
                runId: string,
                employeeId: string,
        ): Promise<StatutoryCalculationResult | undefined> {
                const [result] = await db
                        .select()
                        .from(statutoryCalculationResults)
                        .where(
                                and(
                                        eq(statutoryCalculationResults.payrollRunId, runId),
                                        eq(statutoryCalculationResults.employeeId, employeeId),
                                ),
                        );
                return result;
        }

        async createStatutoryCalculationResult(
                result: InsertStatutoryCalculationResult,
        ): Promise<StatutoryCalculationResult> {
                const [created] = await db
                        .insert(statutoryCalculationResults)
                        .values(result)
                        .returning();
                return created;
        }

        async deleteStatutoryCalculationResultsByRun(runId: string): Promise<void> {
                await db
                        .delete(statutoryCalculationResults)
                        .where(eq(statutoryCalculationResults.payrollRunId, runId));
        }

        // Payroll Policy Settings
        async getPayrollPolicySettings(
                operatorId: string,
        ): Promise<PayrollPolicySettings | undefined> {
                const [settings] = await db
                        .select()
                        .from(payrollPolicySettings)
                        .where(eq(payrollPolicySettings.operatorId, operatorId));
                return settings;
        }

        async createPayrollPolicySettings(
                settings: InsertPayrollPolicySettings,
        ): Promise<PayrollPolicySettings> {
                const [created] = await db
                        .insert(payrollPolicySettings)
                        .values(settings)
                        .returning();
                return created;
        }

        async updatePayrollPolicySettings(
                id: string,
                settings: Partial<InsertPayrollPolicySettings>,
        ): Promise<PayrollPolicySettings> {
                const [updated] = await db
                        .update(payrollPolicySettings)
                        .set({ ...settings, updatedAt: new Date() })
                        .where(eq(payrollPolicySettings.id, id))
                        .returning();
                return updated;
        }

        // Dropoff Form Builder
        async getDropoffForm(
                tenantId: string,
                branchId?: string,
        ): Promise<DropoffForm | undefined> {
                const conditions = [eq(dropoffForms.tenantId, tenantId)];
                if (branchId) {
                        conditions.push(eq(dropoffForms.branchId, branchId));
                } else {
                        conditions.push(sql`${dropoffForms.branchId} IS NULL`);
                }
                const [form] = await db
                        .select()
                        .from(dropoffForms)
                        .where(and(...conditions));
                return form;
        }

        async createDropoffForm(form: InsertDropoffForm): Promise<DropoffForm> {
                const [created] = await db
                        .insert(dropoffForms)
                        .values(form)
                        .returning();
                return created;
        }

        async updateDropoffForm(
                id: string,
                form: Partial<InsertDropoffForm>,
        ): Promise<DropoffForm> {
                const [updated] = await db
                        .update(dropoffForms)
                        .set({ ...form, updatedAt: new Date() })
                        .where(eq(dropoffForms.id, id))
                        .returning();
                return updated;
        }

        async getDropoffFormVersion(
                id: string,
        ): Promise<DropoffFormVersion | undefined> {
                const [version] = await db
                        .select()
                        .from(dropoffFormVersions)
                        .where(eq(dropoffFormVersions.id, id));
                return version;
        }

        async getDropoffFormVersions(
                formId: string,
        ): Promise<DropoffFormVersion[]> {
                return db
                        .select()
                        .from(dropoffFormVersions)
                        .where(eq(dropoffFormVersions.formId, formId))
                        .orderBy(desc(dropoffFormVersions.versionNumber));
        }

        async createDropoffFormVersion(
                version: InsertDropoffFormVersion,
        ): Promise<DropoffFormVersion> {
                const [created] = await db
                        .insert(dropoffFormVersions)
                        .values(version)
                        .returning();
                return created;
        }

        async updateDropoffFormVersion(
                id: string,
                version: Partial<InsertDropoffFormVersion>,
        ): Promise<DropoffFormVersion> {
                const [updated] = await db
                        .update(dropoffFormVersions)
                        .set(version)
                        .where(eq(dropoffFormVersions.id, id))
                        .returning();
                return updated;
        }

        async getLatestDraftVersion(
                formId: string,
        ): Promise<DropoffFormVersion | undefined> {
                const [version] = await db
                        .select()
                        .from(dropoffFormVersions)
                        .where(
                                and(
                                        eq(dropoffFormVersions.formId, formId),
                                        eq(dropoffFormVersions.isDraft, true),
                                ),
                        )
                        .orderBy(desc(dropoffFormVersions.versionNumber))
                        .limit(1);
                return version;
        }

        async getActivePublishedVersion(
                formId: string,
        ): Promise<DropoffFormVersion | undefined> {
                const [form] = await db
                        .select()
                        .from(dropoffForms)
                        .where(eq(dropoffForms.id, formId));
                if (!form?.activePublishedVersionId) return undefined;
                const [version] = await db
                        .select()
                        .from(dropoffFormVersions)
                        .where(eq(dropoffFormVersions.id, form.activePublishedVersionId));
                return version;
        }

        async getI18nTranslations(
                versionId: string,
                lang?: string,
        ): Promise<I18nTranslation[]> {
                const conditions = [eq(i18nTranslations.versionId, versionId)];
                if (lang) {
                        conditions.push(eq(i18nTranslations.lang, lang as any));
                }
                return db
                        .select()
                        .from(i18nTranslations)
                        .where(and(...conditions));
        }

        async upsertI18nTranslation(
                translation: InsertI18nTranslation,
        ): Promise<I18nTranslation> {
                const existing = await db
                        .select()
                        .from(i18nTranslations)
                        .where(
                                and(
                                        eq(i18nTranslations.versionId, translation.versionId),
                                        eq(i18nTranslations.lang, translation.lang),
                                        eq(i18nTranslations.key, translation.key),
                                ),
                        );

                if (existing.length > 0) {
                        const [updated] = await db
                                .update(i18nTranslations)
                                .set({
                                        value: translation.value,
                                        isManualOverride: translation.isManualOverride,
                                        updatedAt: new Date(),
                                })
                                .where(eq(i18nTranslations.id, existing[0].id))
                                .returning();
                        return updated;
                } else {
                        const [created] = await db
                                .insert(i18nTranslations)
                                .values(translation)
                                .returning();
                        return created;
                }
        }

        async bulkUpsertI18nTranslations(
                translations: InsertI18nTranslation[],
        ): Promise<void> {
                for (const translation of translations) {
                        await this.upsertI18nTranslation(translation);
                }
        }

        async createTranslationJob(
                job: InsertTranslationJob,
        ): Promise<TranslationJob> {
                const [created] = await db
                        .insert(translationJobs)
                        .values(job)
                        .returning();
                return created;
        }

        async updateTranslationJob(
                id: string,
                job: Partial<InsertTranslationJob>,
        ): Promise<TranslationJob> {
                const [updated] = await db
                        .update(translationJobs)
                        .set(job)
                        .where(eq(translationJobs.id, id))
                        .returning();
                return updated;
        }

        // ============================================
        // ACCESS ITEMS
        // ============================================

        async getAccessItems(tenantId: string): Promise<AccessItem[]> {
                return db
                        .select()
                        .from(accessItems)
                        .where(eq(accessItems.tenantId, tenantId))
                        .orderBy(desc(accessItems.updatedAt));
        }

        async getAccessItem(id: string): Promise<AccessItem | undefined> {
                const [item] = await db
                        .select()
                        .from(accessItems)
                        .where(eq(accessItems.id, id));
                return item;
        }

        async createAccessItem(item: InsertAccessItem): Promise<AccessItem> {
                const [created] = await db.insert(accessItems).values(item).returning();
                return created;
        }

        async updateAccessItem(
                id: string,
                item: Partial<InsertAccessItem>,
        ): Promise<AccessItem> {
                const [updated] = await db
                        .update(accessItems)
                        .set({ ...item, updatedAt: new Date() })
                        .where(eq(accessItems.id, id))
                        .returning();
                return updated;
        }

        async createAccessViewLog(
                log: InsertAccessViewLog,
        ): Promise<AccessViewLog> {
                const [created] = await db
                        .insert(accessViewLogs)
                        .values(log)
                        .returning();
                return created;
        }

        async getAccessViewLogs(accessItemId: string): Promise<AccessViewLog[]> {
                return db
                        .select()
                        .from(accessViewLogs)
                        .where(eq(accessViewLogs.accessItemId, accessItemId))
                        .orderBy(desc(accessViewLogs.viewedAt));
        }
}

export const storage = new DatabaseStorage();
