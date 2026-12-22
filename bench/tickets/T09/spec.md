# T09 spec: paged beneficiary list

The beneficiary list will grow to thousands of rows. `GET /beneficiaries` must return pages, with input validation at the boundary.
