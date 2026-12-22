# T10 spec: payroll workflow

Payrolls move through `draft → submitted → approved → paid`. Today only approval exists, with its own status check. Build the workflow as a state machine, the handlers that use it, and an export of approved payrolls for the cashier.

Three tickets: 01 first; 02 and 03 both need 01 and can be built side by side.
