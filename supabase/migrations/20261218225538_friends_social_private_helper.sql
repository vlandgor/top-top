-- are_friends is a helper for the friends functions, not for players to ask about any two people
revoke execute on function public.are_friends(uuid, uuid) from authenticated;
