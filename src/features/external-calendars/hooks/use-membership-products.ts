import { useEffect, useState } from 'react';

import { appleDevice, type AppleMembershipProduct } from '@/data/external-calendars/apple-device';
import { membershipProductIds } from '../device-calendar-config';

type MembershipProducts =
  | { status: 'loading' }
  | { status: 'ready'; products: readonly AppleMembershipProduct[] }
  | { status: 'error' };

export function useMembershipProducts() {
  const [result, setResult] = useState<MembershipProducts>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    void appleDevice.listProducts(membershipProductIds).then(
      (products) => { if (current) setResult({ status: 'ready', products }); },
      () => { if (current) setResult({ status: 'error' }); },
    );
    return () => { current = false; };
  }, [attempt]);

  function reload() {
    setResult({ status: 'loading' });
    setAttempt((value) => value + 1);
  }

  return { result, reload };
}
