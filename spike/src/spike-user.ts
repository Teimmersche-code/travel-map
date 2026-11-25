import { useEffect, useState } from 'react'
import { onIdTokenChanged, type User } from 'firebase/auth'
import { auth } from './firebase-client'

export function useSpikeGoogleUser() {
  const [user, setUser] = useState<User | null>()
  useEffect(() => onIdTokenChanged(auth, setUser), [])
  return user?.providerData.some(identity => identity.providerId === 'google.com') ? user : undefined
}
