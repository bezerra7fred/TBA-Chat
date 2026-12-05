import {
  isBlankNoteContent,
  normalizeNoteContent,
  noteTextContent,
} from '../noteContent';

describe('noteContent', () => {
  it('treats the empty rich text document as blank', () => {
    expect(isBlankNoteContent('<p></p>')).toBe(true);
    expect(isBlankNoteContent('<p><br></p>')).toBe(true);
    expect(isBlankNoteContent('<p>&nbsp;</p>')).toBe(true);
    expect(isBlankNoteContent('<p>   </p>')).toBe(true);
    expect(isBlankNoteContent('')).toBe(true);
    expect(isBlankNoteContent(undefined)).toBe(true);
  });

  it('keeps real text as content', () => {
    expect(isBlankNoteContent('<p>Nota</p>')).toBe(false);
    expect(isBlankNoteContent('<p><strong>Nota</strong></p>')).toBe(false);
    expect(noteTextContent('<p>Nota &amp; teste</p>').trim()).toBe(
      'Nota & teste'
    );
  });

  it('does not treat an image-only note as blank', () => {
    expect(isBlankNoteContent('<p><img src="note.png"></p>')).toBe(false);
  });

  it('normalizes by trimming the HTML payload', () => {
    expect(normalizeNoteContent('  <p>Nota</p>  ')).toBe('<p>Nota</p>');
    expect(normalizeNoteContent(undefined)).toBe('');
  });
});
