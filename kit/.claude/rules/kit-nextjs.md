---
paths:
  - "app/**/*.{ts,tsx,js,jsx,mdx}"
  - "src/app/**/*.{ts,tsx,js,jsx,mdx}"
  - "**/*.tsx"
  - "next.config.*"
  - "{src/,}middleware.{ts,js}"
  - "**/actions.{ts,js}"
---

# Next.js

- Read the docs for the installed Next.js version: App Router APIs (params, caching, `cookies()`) change between majors.
- Routes in `app/` stay thin: they call feature code.
- Server Components fetch data. `'use client'` only for interaction, as low in the tree as it goes.
- Every server action and route handler checks who is asking and validates its input on the server, even when the UI hides the button.
- After a write, revalidate what showed the old data (`revalidatePath`, `revalidateTag`).
- Secrets stay on the server. A `NEXT_PUBLIC_` value is public: never a key or password.
- Images through `next/image` with sizes (`priority` on the largest above the fold), fonts through `next/font`, heavy client widgets through `next/dynamic`.
- Loading and error states (`loading.tsx`, `error.tsx`) for routes that fetch.
