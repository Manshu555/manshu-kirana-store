---
name: frontend-deployment-security
description: Audits browser security, React rendering, XSS, CSP, CORS, cookies, HTTPS, headers, Vercel/Render configuration, proxy trust and upload handling.
---

# Frontend and Deployment Security Skill

## Browser/client
- Review dangerous HTML rendering, `dangerouslySetInnerHTML`, URL handling, DOM sinks, markdown rendering and user-generated content.
- Check XSS protections, CSP feasibility, Trusted Types where appropriate, clickjacking/frame-ancestors, referrer policy and MIME sniffing.
- Ensure sensitive tokens are not stored in localStorage/sessionStorage unless a documented threat model justifies it.
- Check cookie flags and CSRF strategy.
- Verify frontend bundles do not contain private API keys or secrets.
- Validate external links, redirects and postMessage origins.
- Review PII exposure in analytics, browser console and client error logs.

## Deployment
- Verify HTTPS, HSTS, secure cookies, allowed origins, API proxy behavior and trusted proxy configuration.
- Ensure backend trusts forwarded headers only from known proxies.
- Check Render/Vercel settings and manifests without modifying remote configuration.
- Verify security headers at the correct layer and avoid conflicting duplicate policies.
- Review upload MIME sniffing, file size limits, extension/content mismatch, storage permissions, malware scanning needs and signed URL expiry.
- Check CORS, CSP, rate limits and API gateway behavior end to end.

## Rules
No deployment, DNS/domain change, secret change, firewall change, production test or cloud-console mutation during audit.
