export function formatPhone(raw: string) {
  const digits = raw.replace(/\D/g, '');
  if (!digits || raw === '+') return '';
  const number =
    !raw.startsWith('+') && digits.length === 10
      ? digits
      : digits.replace(/^[78]/, '').slice(0, 10);
  return (
    '+7' +
    (number ? ' (' + number.slice(0, 3) : '') +
    (number.length > 3 ? ') ' + number.slice(3, 6) : '') +
    (number.length > 6 ? '-' + number.slice(6, 8) : '') +
    (number.length > 8 ? '-' + number.slice(8) : '')
  );
}

export function maskInput(input: HTMLInputElement, type: 'tel' | 'otp') {
  const format = type === 'tel' ? formatPhone : (s: string) => s.replace(/\D/g, '').slice(0, 4);
  const raw = input.value;
  const end = input.selectionStart ?? raw.length;
  const position = format(raw.slice(0, end)).length;
  input.value = format(raw);
  input.setSelectionRange(position, position);
}
