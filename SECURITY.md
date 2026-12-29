# Security

Write to security@does.rest if you find a security problem. Tell us how to repeat it and what someone could do with it. Please don’t open a public issue before a fix is out.

Only the newest release gets fixes.

## Good to know when you host it yourself

- Everyone with the access key can do everything. Use HTTPS and don’t share the key.
- Keys for models and tools are encrypted with `APP_SECRET`. Whoever has the database and this secret can read them.
- Agents read text from pages and tools, and such text can try to mislead them. That’s why every connected tool asks first until you allow it. Think twice before you allow tools that send, pay or delete.
- Agents can’t open private network addresses. Models and tools that you connect yourself can be on your own network.
