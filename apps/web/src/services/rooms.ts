import { roomCatalog, roomLobby, roomReply, type RoomCommand } from '@f1/shared'
import { request, ApiError } from './api'
import { modeSession } from './modes'
const root = '/v3/rooms'
let token = ''
export async function initRooms() {
  token = (await modeSession()).csrfToken
}
export const listRooms = (search: string) =>
  request(root + '?' + new URLSearchParams({ search }), roomLobby)
export const getCatalog = (version?: string) =>
  request(root + '/catalog' + (version ? '?' + new URLSearchParams({ version }) : ''), roomCatalog)
export async function command(body: RoomCommand) {
  if (!token) await initRooms()
  try {
    return await request(root, roomReply, {
      method: 'POST',
      headers: { 'X-F1-Mode-Contract': 'rooms-v1', 'X-F1-CSRF': token },
      body: JSON.stringify(body),
    })
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) token = ''
    throw e
  }
}
