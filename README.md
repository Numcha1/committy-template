# COMMITTY

An Angular template for tracking service agreements, capital commitments, letters of guarantee, and reporting-period balances. The application starts with an empty register. Entries you add are stored in the current browser using localStorage.

## Run locally

Use Node.js 26 and npm. From the project folder:

```powershell
npm.cmd ci
npm.cmd start -- --prebundle=false
```

Open [http://localhost:4200](http://localhost:4200). On macOS and Linux, use `npm` in place of `npm.cmd`.

## Verify

```powershell
npm.cmd test -- --watch=false
npm.cmd run build
```

The production site is generated in `dist/my-app/browser`.

## Capital payments

Create the matching Capital entries first. Use the blank Excel template available in the Capital page to import payment reference numbers, payment dates, and amounts. Review the matched records before confirming the import.
