# T05 spec: flaky audit test

CI fails now and then on `test/audit.test.ts`, mostly when the runner is busy. Nobody changed the audit log; the tests wait on real time.
