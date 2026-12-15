-- Reading a QR or code at the gate failed with "cannot execute INSERT in a read-only transaction":
-- the area-filtered wrappers (0113) were marked STABLE, but the functions they call record an audit row.
-- Same for the attendance list with full CPF. Both wrappers become VOLATILE, like what they call.
ALTER FUNCTION public.portaria_identify(uuid, text, text) VOLATILE;
ALTER FUNCTION public.attendance_list(uuid, uuid, boolean) VOLATILE;
