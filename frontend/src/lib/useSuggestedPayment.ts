import { useState } from 'react'
import type { PaymentSuggestion } from '../api/types'

/** Payment method and account, pre-filled from the last time until the user chooses. '' is the default account. */
export function useSuggestedPayment(fallbackMethod: string, hint: PaymentSuggestion | undefined) {
  const [chosenMethod, setMethod] = useState<string | null>(null)
  const [chosenAccount, setAccountId] = useState<string | null>(null)
  const method = chosenMethod ?? hint?.method ?? fallbackMethod
  // The suggested account belongs to the suggested method, so it is dropped if another method is picked.
  const suggested = hint?.accountId && (chosenMethod === null || chosenMethod === hint.method) ? String(hint.accountId) : ''
  return { method, accountId: chosenAccount ?? suggested, setMethod, setAccountId }
}
