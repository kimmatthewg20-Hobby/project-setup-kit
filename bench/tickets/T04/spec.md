# T04 spec: validator role and tighter permissions

The provincial office adds a third role, `validator`, who checks and approves payrolls but must never change beneficiary records. At the same time the audit found two holes: encoders can edit beneficiaries of any barangay, and an admin can approve a payroll they encoded themselves.

The web page hides buttons by role (`src/ui/menu.ts`), but hiding a button protects nothing: every rule must hold at the server, in `handle()`.
