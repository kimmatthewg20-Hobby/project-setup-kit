# T02 spec: wage rounding bug

Report from the field office: "2 days × ₱520.05 shows ₱1,040.09 on the payroll, it should be ₱1,040.10." Wages are integer centavos everywhere, but `computeWage` goes through pesos as a float.

While fixing it, add the half-day rule the program office asked for.
