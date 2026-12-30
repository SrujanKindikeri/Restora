# Phase 14 — Employees & Workforce Management

## Overview
Phase 14 provides centralized Employee & Workforce Management integrated with `apps.accounts` (optional authentication account linking), `apps.access_control` (RBAC), `apps.organizations` (branch assignments & `OrganizationActivity`), and `apps.workspace` (`OperationalNotification`).

## Core Design Principles
- **Separation of Profile, Account, and Role**: `Employee` records exist independently of `accounts.User` and can be linked via `link_employee_to_user`. Branch access and roles reuse `access_control.BranchAccessAssignment` and `Role`.
- **Attendance & Shifts**: Server-timestamped check-in/check-out (`check_in_employee`, `check_out_employee`) prevent duplicate active check-ins and handle overnight shifts. `assign_employee_to_shift` blocks overlapping shifts and approved leave conflicts.
- **Leave Balances**: `review_leave_request` uses `select_for_update()` and idempotent `LeaveBalanceTransaction` records (`leave-approve:{id}`) so retries cannot double-deduct balances.
- **Payroll**: `calculate_payroll_run` computes `Decimal` earnings from approved attendance (`worked_minutes`, `overtime_minutes`), effective-dated `EmployeeCompensation`, and `SalaryStructure`. Finalized runs generate immutable `Payslip` snapshots and reject further edits.

## Migrations & Verification
```bash
cd backend
python manage.py migrate
python manage.py test apps.workforce apps.crm apps.inventory apps.menu apps.kitchen
```
