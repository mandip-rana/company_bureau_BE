# Notifications Socket (real-time updates)

The notification **count** and **new notification** events are pushed in real time over Socket.IO. The list is still loaded via **GET /api/v1/notifications/list** when the user opens the panel (no change).

## Connection

- **URL**: Same host as the **API** (e.g. `https://api.your-domain.com`), not the Vite/frontend URL. Socket.IO shares the API HTTP server.
- **One connection only**: Use a **single** `io(API_URL)` client for both notifications and email. Do not open a second Socket.IO connection for `email:new` — listen on the same socket (see below).
- **Auth**: Send the JWT access token in the handshake so the server can identify the user and join them to their room.

### Client example (browser)

```js
import { io } from 'socket.io-client';

const token = 'YOUR_ACCESS_TOKEN'; // e.g. from auth state

const socket = io(BASE_URL, {
  auth: { token },
  // or query: { token },
});
```

## Emit on connection

As soon as the user connects, the server sends their current **unread count** (`notification:unread_count`). The badge can load instantly without calling **GET /api/v1/notifications/unread-count** on page load (optional: you can still use the REST endpoint if you prefer).

## Events to listen for

### 1. `notification:unread_count`

- **Payload**: `{ count: number }` — current unread count for the authenticated user.
- Use this to update the badge. When the user clicks the bell, keep calling **GET /api/v1/notifications/list** as today.

### 2. `notification:new`

- **Payload**: `{ id: number, title: string, message: string }` — a new notification for the user.
- Use this to show a toast instantly (e.g. “New Task Assigned”, “You have been assigned a task”) without waiting for the user to open the list.

Example payload:

```json
{
  "id": 55,
  "title": "Task assigned",
  "message": "Task \"Discuss company structure\" assigned to you."
}
```

## When the server emits

- **`notification:unread_count`** is emitted:
  - On connection (so the badge loads instantly).
  - When a new notification is created for the user (task/lead assigned, task completed with notify_me).
  - When the user marks one as read, marks all as read, or dismisses one.

- **`notification:new`** is emitted when a new notification is created for the user (task assigned, lead assigned, task completed with notify_me). Not sent when the notification was deduplicated (e.g. same uniqueKey).

**Order when both are sent:** The server always emits **`notification:new`** first, then **`notification:unread_count`**, so the badge count matches the toast immediately.

### 3. `email:new` (Outlook sync / webhooks)

- **Payload**: `{ mailboxEmail, mailboxType, message }` — new mail saved in CRM for a connected mailbox.
- Listen on the **same** socket instance as notifications:

```js
socket.on('email:new', (payload) => {
  // refresh inbox list, etc.
});
```

Existing REST behaviour is unchanged: list, unread-count, mark-as-read, mark-all-read, dismiss all work as before.

## CORS troubleshooting

If the browser shows a CORS error on API or Socket.IO:

1. Set production env: `CORS_ORIGIN=https://your-frontend-domain.com` (exact scheme + host; add `FRONTEND_URL` too).
2. Connect Socket.IO to the **API** base URL, not the frontend dev server.
3. Use **one** `io()` connection — multiple clients to the same API are allowed but unnecessary.
4. Ensure deploy includes `cross-origin` helmet policy (see `src/app.js`).
