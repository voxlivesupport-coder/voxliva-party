# TURN deployment (coturn)

## Recommended choice

For VoxLiva using LiveKit Cloud, start with LiveKit Cloud's built-in TURN and do not deploy a second TURN service unless carrier/NAT testing demonstrates a need. For self-hosted LiveKit, evaluate LiveKit's built-in TURN first. Deploy coturn separately only when you need TURN for the WebRTC mesh fallback or a separately managed relay.

## Environment

- `TURN_URLS`: comma-separated ICE URLs, for example `turn:turn.example.com:3478?transport=udp,turn:turn.example.com:3478?transport=tcp,turns:turn.example.com:5349?transport=tcp`.
- `TURN_SHARED_SECRET`: same high-entropy secret as coturn `static-auth-secret`. The server generates a time-limited username (`expiry:userId`) and HMAC-SHA1 credential.
- Alternatively `TURN_USERNAME` and `TURN_CREDENTIAL` provide static credentials. Prefer the shared-secret mode for production.
- `STUN_URLS`: optional comma-separated STUN URLs for mesh voice.

## coturn

1. Install coturn on a public host with a stable public IP.
2. Copy `deploy/coturn/turnserver.conf` to `/etc/turnserver.conf` and replace the realm, server name, secret and TLS certificate paths.
3. Generate a secret with `openssl rand -hex 32`. Put it in coturn and `TURN_SHARED_SECRET`; never commit it.
4. Open UDP/TCP 3478, TCP 5349, and the configured relay range UDP 50000-60000. For TLS on 443, configure a separate listener/proxy only after validating coturn's TLS and firewall setup.
5. Start/restart coturn and inspect its logs. Verify allocations from both Wi-Fi and mobile networks.

## Security notes

- Do not expose the TURN shared secret to the browser. Only expiring per-user credentials are returned in the ICE server configuration.
- Restrict relay destinations to public IP ranges. Review private/reserved ranges for your deployment's network topology.
- Use valid TLS certificates for `turns:`. Monitor allocation counts, bandwidth, abuse and expiry.
- LiveKit's `rtcConfig` and the mesh fallback receive the configured ICE server list; this does not prove the relay is reachable. Test on real carrier networks.

## Verification status

The HMAC credential derivation is covered by `tests/voice.test.js` (unit test). TURN allocation, TLS, UDP reachability and restrictive-carrier behavior are **IMPLEMENTED, NOT VERIFIED** until tested from real networks.
