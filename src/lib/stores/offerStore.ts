import { create } from 'zustand';

export interface Offer {
  /** What the person was about to do takes this many credits. */
  need?: number;
  /** Where to go back to if the payment has to leave the page. The current page otherwise. */
  returnTo?: string;
}

/** The dashboard, which is out of reach while the offer is open over it. */
export const APP_SHELL_ID = 'app-shell';

interface OfferState {
  offer: Offer | null;
  open: (offer?: Offer) => void;
  close: () => void;
}

/** The credit offer, shown over whatever the person is doing so that nothing they entered is lost. */
export const useOfferStore = create<OfferState>((set) => ({
  offer: null,
  open: (offer = {}) => set({ offer }),
  close: () => set({ offer: null }),
}));
