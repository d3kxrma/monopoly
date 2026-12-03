import type { Offer } from '@monopoly/shared';
import { checkBalance, sendToLog } from '../game';
import { getRoom, type PendingOffer, type Room } from '../rooms';
import { reject, type AppServer, type AppSocket } from './types';

// The client shows an offer for 20 seconds; allow a little extra for latency.
const OFFER_TTL_MS = 25 * 1000;

// Remove and return the pending offer the owner is answering. The answer comes
// from the client, so it only counts if it matches an offer really made to them.
const takeOffer = (room: Room, ownerId: string, answer: Offer): PendingOffer | undefined => {
  const index = room.offers.findIndex((offer) => (
    offer.ownerId === ownerId
    && offer.tileID === answer.tileID
    && offer.buyerId === answer.playerId
    && offer.price === answer.price
    && offer.expiresAt > Date.now()
  ));
  return index === -1 ? undefined : room.offers.splice(index, 1)[0];
};

export function registerTradingHandlers(io: AppServer, socket: AppSocket): void {
  // List a property on the open market.
  socket.on('put on open market', (saleInfo) => {
    const room = getRoom(socket.data.roomId);
    if (!room || !saleInfo) return;
    const { state } = room;
    const { tileID, price } = saleInfo;
    const sellerName = state.players[socket.data.playerId]?.name;
    // Only the tile's owner may list it, and the price must be a positive whole
    // number: a string would be glued onto the seller's balance.
    const owner = state.boardState.ownedProps[tileID];
    if (!sellerName) return;
    if (!owner || owner.id !== socket.data.playerId) { reject(socket, 'rejected.notYours'); return; }
    if (!Number.isInteger(price) || price <= 0) { reject(socket, 'rejected.badAmount'); return; }
    const tileName = room.pack.tiles[tileID].streetName;
    state.boardState.openMarket[tileID] = {
      seller: socket.data.playerId,
      price,
      sellerName,
      tileName,
    };
    io.to(room.id).emit('update', state);
  });

  // Remove a property listing (only the seller may).
  socket.on('remove sale', (item) => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    const tile = Number(item);
    if (!state.boardState.openMarket[tile]) { reject(socket, 'rejected.notListed'); return; }
    if (state.boardState.openMarket[tile].seller !== socket.data.playerId) { reject(socket, 'rejected.notYours'); return; }
    delete state.boardState.openMarket[tile];
    const playerName = state.players[socket.data.playerId]?.name ?? '';
    sendToLog(state, 'log.removedSale', { name: playerName, tile });
    io.to(room.id).emit('update', state);
  });

  // Buy a property from the open market.
  socket.on('make sale', (item) => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    const tile = Number(item);
    if (!state.players[socket.data.playerId]) return;
    if (!state.boardState.openMarket[tile]) { reject(socket, 'rejected.notListed'); return; }
    const { seller, price, sellerName } = state.boardState.openMarket[tile];
    // Can't buy your own listing, and you must be able to afford it.
    if (seller === socket.data.playerId) { reject(socket, 'rejected.ownListing'); return; }
    if (state.players[socket.data.playerId].accountBalance < price) {
      sendToLog(state, 'log.cantAfford', { name: state.players[socket.data.playerId].name, tile });
      io.to(room.id).emit('update', state);
      return;
    }
    const buyerName = state.players[socket.data.playerId].name;
    if (state.players[seller]) state.players[seller].accountBalance += price;
    state.players[socket.data.playerId].accountBalance -= price;
    state.boardState.ownedProps[tile].id = socket.data.playerId;
    state.boardState.ownedProps[tile].color = state.players[socket.data.playerId].color;
    delete state.boardState.openMarket[tile];
    sendToLog(state, 'log.boughtFrom', { name: buyerName, tile, seller: sellerName });
    checkBalance(state, true);
    io.to(room.id).emit('update', state);
  });

  // Make a private offer to a property owner.
  socket.on('make offer', (item) => {
    const room = getRoom(socket.data.roomId);
    if (!room || !item) return;
    const { state } = room;
    const { tileID, price } = item;
    // The buyer is always the socket making the offer — never trust a
    // client-supplied playerId, which could be spoofed to impersonate someone.
    const buyerId = socket.data.playerId;
    const buyerName = state.players[buyerId]?.name;
    const tileOwner = state.boardState.ownedProps[tileID]?.id;
    if (!buyerName) return;
    if (!tileOwner) { reject(socket, 'rejected.noOwner'); return; }
    if (tileOwner === buyerId) { reject(socket, 'rejected.alreadyYours'); return; }
    if (!Number.isInteger(price) || price <= 0) { reject(socket, 'rejected.badAmount'); return; }
    const tileName = room.pack.tiles[tileID].streetName;
    room.offers = room.offers.filter((offer) => offer.expiresAt > Date.now());
    room.offers.push({
      tileID, buyerId, ownerId: tileOwner, price, expiresAt: Date.now() + OFFER_TTL_MS,
    });
    io.to(tileOwner).emit('offer on prop', {
      tileID, price, playerId: buyerId, buyerName, tileName,
    });
  });

  // Owner declines a private offer.
  socket.on('decline offer', (offer) => {
    const room = getRoom(socket.data.roomId);
    if (!room || !offer) return;
    const { state } = room;
    const ownerID = socket.data.playerId;
    const pending = takeOffer(room, ownerID, offer);
    if (!pending) { reject(socket, 'rejected.offerGone'); return; }
    if (!state.players[ownerID]) return;
    const { buyerId, tileID, price } = pending;
    const ownerName = state.players[ownerID].name;
    io.to(buyerId).emit('offer declined', { tileID, price, ownerName });
  });

  // Owner accepts a private offer.
  socket.on('accept offer', (offer) => {
    const room = getRoom(socket.data.roomId);
    if (!room || !offer) return;
    const { state } = room;
    const ownerID = socket.data.playerId;
    const pending = takeOffer(room, ownerID, offer);
    if (!pending) { reject(socket, 'rejected.offerGone'); return; }
    const { buyerId: playerId, tileID, price } = pending;
    // They must still own the property, and the buyer must still exist.
    if (state.boardState.ownedProps[tileID]?.id !== ownerID || !state.players[playerId]) { reject(socket, 'rejected.offerGone'); return; }
    const ownerName = state.players[ownerID].name;
    const buyerName = state.players[playerId].name;
    // The buyer must still be able to afford the agreed price.
    if (state.players[playerId].accountBalance < price) {
      sendToLog(state, 'log.cantAfford', { name: buyerName, tile: tileID });
      io.to(room.id).emit('update', state);
      return;
    }
    state.players[ownerID].accountBalance += price;
    state.players[playerId].accountBalance -= price;
    state.boardState.ownedProps[tileID].id = playerId;
    state.boardState.ownedProps[tileID].color = state.players[playerId].color;
    sendToLog(state, 'log.privateSale', {
      name: buyerName, tile: tileID, seller: ownerName, price,
    });
    io.to(playerId).emit('offer accepted', { tileID, price, ownerName });

    if (state.boardState.openMarket[tileID]) delete state.boardState.openMarket[tileID];
    checkBalance(state, true);
    io.to(room.id).emit('update', state);
  });
}
