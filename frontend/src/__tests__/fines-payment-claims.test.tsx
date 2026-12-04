import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastViewport } from '@astryxdesign/core/Toast';
import { ManageFines, CLAIM_UNDO_MS } from '../pages/player/FinesView';

const { mockGet, mockPut } = vi.hoisted(() => ({ mockGet: vi.fn(), mockPut: vi.fn() }));
vi.mock('../api/client', () => ({ api: { get: mockGet, post: vi.fn(), put: mockPut } }));
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { userId: 'admin1', name: 'Fine Admin', role: 'player', isFineAdmin: true } }),
}));

const claim = (fineId: string, playerId: string, playerName: string, amountDkk: number, typeLabel: string, paidClaimedAt: string) => ({
  fineId, playerId, playerName, amountDkk, typeLabel, reason: null, matchId: 'm1', matchLabel: null,
  status: 'payment_claimed', disputed: false, disputeNote: null, createdAt: paidClaimedAt,
  approvedAt: paidClaimedAt, paidClaimedAt, confirmedAt: null,
});

const ADMIN = {
  pendingApproval: [],
  paymentClaimed: [
    claim('f1', 'villads', 'Villads Stokholm', 50, 'Brok over tildelt bøde', '2026-12-03T10:00:00Z'),
    claim('f2', 'villads', 'Villads Stokholm', 100, '15+ min forsinket', '2026-12-03T10:00:00Z'),
    claim('f3', 'anton', 'Anton Knudsen', 25, '0-15 min forsinket', '2026-12-01T10:00:00Z'),
  ],
  overview: [], treasury: { collectedDkk: 0, outstandingDkk: 0 }, paymentInfo: '12345678',
};

function renderManage() {
  mockGet.mockImplementation((url: string) => Promise.resolve({ data: { data: url === '/fines/admin' ? ADMIN : [] } }));
  mockPut.mockResolvedValue({ data: {} });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><ToastViewport><ManageFines /></ToastViewport></QueryClientProvider>);
}

const cards = () => screen.getAllByTestId('payment-claim');
const card = (name: string) => cards().find(c => c.textContent?.includes(name))!;

describe('Payments to confirm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => vi.useRealTimers());

  it('groups claims per player with the total, oldest claim first', async () => {
    renderManage();
    await waitFor(() => expect(cards()).toHaveLength(2));
    expect(screen.getByText('Payments to confirm (2)')).toBeInTheDocument();
    expect(cards()[0]).toHaveTextContent('Anton Knudsen');
    const v = card('Villads');
    expect(v).toHaveTextContent('150');
    expect(within(v).getByRole('button', { name: /2 fines/ })).toBeInTheDocument();
  });

  it('confirm all sends every fine once the undo window runs out', async () => {
    renderManage();
    await waitFor(() => expect(cards()).toHaveLength(2));
    await userEvent.click(within(card('Villads')).getByRole('button', { name: 'Confirm all' }));
    expect(cards()).toHaveLength(1);
    expect(mockPut).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(CLAIM_UNDO_MS + 10));
    expect(mockPut).toHaveBeenCalledWith('/fines/f1/confirm-paid');
    expect(mockPut).toHaveBeenCalledWith('/fines/f2/confirm-paid');
    expect(mockPut).toHaveBeenCalledTimes(2);
  });

  it('undo brings the card back and sends nothing', async () => {
    renderManage();
    await waitFor(() => expect(cards()).toHaveLength(2));
    await userEvent.click(within(card('Anton')).getByRole('button', { name: 'Not received' }));
    expect(cards()).toHaveLength(1);
    await userEvent.click(await screen.findByRole('button', { name: 'Undo', hidden: true }));
    expect(cards()).toHaveLength(2);
    await act(() => vi.advanceTimersByTimeAsync(CLAIM_UNDO_MS + 10));
    expect(mockPut).not.toHaveBeenCalled();
  });

  it('a single fine can be confirmed from the expanded list', async () => {
    renderManage();
    await waitFor(() => expect(cards()).toHaveLength(2));
    const v = card('Villads');
    await userEvent.click(within(v).getByRole('button', { name: /2 fines/ }));
    const rows = within(v).getAllByRole('listitem');
    await userEvent.click(within(rows[1]).getByRole('button', { name: 'Confirm' }));
    await act(() => vi.advanceTimersByTimeAsync(CLAIM_UNDO_MS + 10));
    expect(mockPut).toHaveBeenCalledWith('/fines/f2/confirm-paid');
    expect(mockPut).toHaveBeenCalledTimes(1);
  });
});
