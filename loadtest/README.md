# VoxLiva load-test scripts

These scripts are templates; no load numbers are claimed until they are executed against a dedicated staging environment with its machine/database/network specification recorded.

## REST (k6)

```bash
BASE_URL=https://staging.example.com ACCESS_TOKEN='<test-user-access-token>' ROOM_ID='<test-room-public-id>' VUS=5 DURATION=1m k6 run loadtest/rest.js
```

The script measures room-list and voice-token request latency. It does not publish real audio and must not be treated as a LiveKit media capacity test.

## Socket.IO (Artillery)

```bash
BASE_URL=https://staging.example.com ACCESS_TOKEN='<test-user-access-token>' ROOM_ID='<test-room-public-id>' npx artillery run loadtest/socketio.artillery.yml
```

The test account must be permitted to enter the test room. Run against staging only; use a dedicated test room and test identities. Verify Artillery's Socket.IO auth payload format against the installed Artillery version before treating the run as valid.

## LiveKit media

Install the LiveKit CLI matching the deployed server version and run `lk load-test --help` to confirm the supported flags for that CLI version. Then run its participant/media load test against a dedicated LiveKit staging project, using environment-provided API credentials. Do not paste API secrets into shell history or commit them. Record CLI version, flags, machine specs, region, participant count, packet loss, CPU, bandwidth and failure rate.

**Status:** scripts added; no load tests run; capacity is not advertised.
