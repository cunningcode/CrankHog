import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../../db/db'
import { readRider, saveRider } from '../../db/rider'
import { communityStore } from '../../community/runtime'
import { NameEditor, PhotoEditor } from './IdentityEditor'

const PHOTO = 'data:image/jpeg;base64,AAAA'
const NEW_PHOTO = 'data:image/jpeg;base64,BBBB'
const photoFromFile = vi.hoisted(() => vi.fn())
vi.mock('../../db/rider', async (real) => ({ ...(await real<object>()), photoFromFile }))

const profile = { userId: 'u1', displayName: 'Rider', photo: null } as unknown as NonNullable<ReturnType<typeof communityStore.getState>['profile']>

beforeEach(async () => {
  await db().delete()
  await db().open()
  communityStore.setState({ profile })
  photoFromFile.mockReset()
})
afterEach(() => {
  cleanup()
  communityStore.setState({ profile: null })
})

describe('your name on your profile', () => {
  const edit = async (to: string) => {
    render(<NameEditor>Ray</NameEditor>)
    fireEvent.click(screen.getByTestId('profile-name-edit'))
    fireEvent.change(screen.getByTestId('profile-name'), { target: { value: to } })
  }

  it('saves on Enter, and your Community profile has it at once', async () => {
    await edit('  Ray F ')
    fireEvent.keyDown(screen.getByTestId('profile-name'), { key: 'Enter' })
    await screen.findByTestId('profile-name-edit')
    expect((await readRider()).name).toBe('Ray F')
    expect(communityStore.getState().profile?.displayName).toBe('Ray F')
  })

  it('leaves it alone on Escape', async () => {
    await saveRider({ name: 'Ray' })
    await edit('Someone else')
    fireEvent.keyDown(screen.getByTestId('profile-name'), { key: 'Escape' })
    expect(screen.getByRole('heading').textContent).toBe('Ray')
    expect((await readRider()).name).toBe('Ray')
  })

  it('refuses a listed word', async () => {
    await edit('Shithead')
    fireEvent.click(screen.getByText('Save'))
    await screen.findByRole('alert')
    expect((await readRider()).name).toBeNull()
  })
})

describe('your photo on your profile', () => {
  it('adds one, keeping your name', async () => {
    await saveRider({ name: 'Ray' })
    photoFromFile.mockResolvedValue(NEW_PHOTO)
    render(<PhotoEditor>RF</PhotoEditor>)
    fireEvent.change(screen.getByTestId('profile-photo-input'), { target: { files: [new File(['x'], 'me.png', { type: 'image/png' })] } })
    await waitFor(() => expect(communityStore.getState().profile?.photo).toBe(NEW_PHOTO))
    expect(await readRider()).toEqual({ name: 'Ray', photo: NEW_PHOTO })
  })

  it('removes the one there', async () => {
    await saveRider({ photo: PHOTO })
    render(<PhotoEditor>RF</PhotoEditor>)
    fireEvent.keyDown(await screen.findByLabelText('Change your photo'), { key: 'Enter' })
    fireEvent.click(await screen.findByTestId('profile-photo-remove'))
    await waitFor(async () => expect((await readRider()).photo).toBeNull())
  })

  it('says why a file won’t do', async () => {
    photoFromFile.mockRejectedValue(new Error('That file is not an image.'))
    render(<PhotoEditor>RF</PhotoEditor>)
    fireEvent.change(screen.getByTestId('profile-photo-input'), { target: { files: [new File(['x'], 'a.txt')] } })
    expect((await screen.findByRole('alert')).textContent).toContain('not an image')
  })
})
