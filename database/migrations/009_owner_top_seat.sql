-- Owner top seat ("throne") is seat index 8. It is a real seat so the owner can never appear twice
-- (top + numbered seat). Existing rooms get the extra seat; numbered seats 0-7 are unchanged.
ALTER TABLE room_seats DROP CONSTRAINT IF EXISTS room_seats_seat_index_check;
ALTER TABLE room_seats ADD CONSTRAINT room_seats_seat_index_check CHECK (seat_index BETWEEN 0 AND 8);
INSERT INTO room_seats(room_id, seat_index, locked)
  SELECT id, 8, false FROM rooms
  ON CONFLICT (room_id, seat_index) DO NOTHING;
-- Safety net: a user can never hold two seats in one room (already unique), and each owner has one open room.
