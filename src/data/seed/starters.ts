import type { BoardColor, Exercise } from '../../core/validation/schemas';

export interface StarterCourse {
  id: string;
  title: string;
  color: BoardColor;
  description: string;
  pgn: string;
  exercisesBySanPly: Record<string, Exercise>;
}

export const STARTER_COURSES: StarterCourse[] = [
  {
    id: 'starter-spanish-white',
    title: 'Spanish Opening (Ruy Lopez)',
    color: 'w',
    description:
      'Classical 1.e4 weapon for White covering the Morphy Defense, Berlin Defense, and Steinitz Defense.',
    pgn: `
[Event "Spanish Opening (Ruy Lopez)"]
[Site "Chess Lab"]

1. e4 { Seize central space and open diagonals for your queen and light-squared bishop. [%cal Ge2e4] [%csl Gd5,Gf5] }
1... e5
2. Nf3! { Develop with tempo by attacking Black's undefended e5 pawn. [%cal Gg1f3,Rf3e5] [%csl Re5] }
2... Nc6
3. Bb5 { The Spanish Bishop! Pressure the c6 knight that defends e5 and prepare rapid castling. [%cal Gf1b5,Rb5c6,Rc6e5] [%csl Rc6,Re5] }
3... a6 { The Morphy Defense: Black questions the bishop immediately. }
(3... Nf6 { The Berlin Defense: Black counterattacks e4 right away. }
  4. O-O! { Ignore e4 for a moment — your rook will soon own the open e-file. [%cal Ge1g1,Gf1e1] }
  4... Nxe4
  5. d4 { Strike the center while Black's king is still on e8. [%cal Gd2d4,Gd4e5] [%csl Gd4,Ge5] }
  5... Nd6 { Black attacks the b5 bishop and blocks the e-file. }
  6. Bxc6 { Damage Black's queenside pawn structure before winning e5 back. [%cal Gb5c6] }
  6... dxc6
  7. dxe5 { Reclaim the pawn with tempo against the d6 knight. [%cal Gd4e5,Re5d6] }
  7... Nf5
  8. Qxd8+ { Trade queens into the famous Berlin endgame where White has a clean 4-on-3 kingside majority. [%cal Gd1d8] [%csl Ge5,Gf2,Gg2,Gh2] }
  8... Kxd8
)
(3... d6 { The Steinitz Defense: solid, but passive for Black's dark-squared bishop. }
  4. d4! { Open the center immediately while Black is cramped. [%cal Gd2d4,Gd4e5] [%csl Gd4] }
  4... Bd7
  5. Nc3 { Develop naturally and keep full central tension. [%cal Gb1c3] }
  5... Nf6
  6. O-O { Complete development with a clear space advantage and easy play. [%cal Ge1g1] }
)
4. Ba4 { Keep the pin and long-term pressure on the a4-e8 diagonal. [%cal Gb5a4,Ra4c6] }
4... Nf6
5. O-O { Castle first — e4 is indirectly defended by Re1 tactics. [%cal Ge1g1,Gf1e1] }
5... Be7
6. Re1! { Now defend e4 solidly and threaten Bxc6 followed by Nxe5. [%cal Gf1e1,Ge1e4] [%csl Re5] }
6... b5
7. Bb3 { Tuck the Spanish bishop onto the deadly a2-g8 diagonal aiming at f7. [%cal Ga4b3,Rb3f7] [%csl Rf7] }
7... d6
8. c3 { Prepare the d2-d4 central break and create a c2 retreat square for your bishop. [%cal Gc2c3,Gd2d4,Gb3c2] [%csl Gd4,Gc2] }
8... O-O
9. h3 { Prevent ...Bg4 pinning your f3 knight before you play d4 and Nbd2-f1-g3. [%cal Gh2h3,Rh3g4] [%csl Gg4] }
`,
    exercisesBySanPly: {
      'Bb5:5': {
        prompt: 'What is the main strategic point of 3. Bb5 in the Spanish Opening?',
        choices: [
          'To win the e5 pawn immediately on the next move',
          'To pressure the c6 defender of e5, fight for central control, and prepare quick castling',
          'To trade off White’s light-squared bishop on move 4 no matter what Black plays',
        ],
        answerIndex: 1,
        explanation:
          '3. Bb5 puts lasting pressure on c6 and e5 while clearing the kingside for O-O. After 3...a6 4.Bxc6 dxc6 5.Nxe5? loses the pawn back to 5...Qd4!',
      },
      'c3:15': {
        prompt: 'Why does White play 8. c3 before pushing d4 in the Closed Spanish?',
        choices: [
          'To support d2-d4 with a pawn and give the b3 bishop a safe retreat on c2',
          'To prepare b2-b4 on the queenside',
          'To stop Black’s queen from reaching d4',
        ],
        answerIndex: 0,
        explanation:
          'c3 backs up a future d4 break and opens the c2 square so the prized Spanish bishop escapes ...Na5.',
      },
    },
  },
  {
    id: 'starter-alekhine-black',
    title: "Alekhine's Defense",
    color: 'b',
    description:
      'Hypermodern 1...Nf6 counterattack for Black covering the Modern Variation, Four Pawns Attack, Exchange Variation, and 2.Nc3.',
    pgn: `
[Event "Alekhine's Defense"]
[Site "Chess Lab"]

1. e4
1... Nf6! { Provoke White's pawns forward! You invite e5 so you can undermine an overextended center later. [%cal Gg8f6,Rf6e4] [%csl Re4] }
2. e5 { The main test: White chases the knight with tempo. }
(2. Nc3 { White declines the chase and defends e4 quietly. }
  2... d5! { Strike the center immediately — you get a comfortable Scandinavian-style game with a tempo up. [%cal Gd7d5,Rd5e4] [%csl Gd5] }
  3. exd5
  3... Nxd5 { Centralize the knight cleanly with easy development (...g6, ...Bg7, ...O-O or ...Nc6). [%cal Gf6d5] }
)
2... Nd5 { Centralize the knight; if White pushes c4, it simply steps to b6 and eyes d4 and c4. [%cal Gf6d5] [%csl Gd5] }
3. d4 { White builds a broad center. }
(3. c4 { Immediate chase — often transposes to the Four Pawns or Exchange. }
  3... Nb6 { Retreat safely while eyeing the c4 and d4 pawns. [%cal Gd5b6,Rb6c4] }
  4. d4
  4... d6! { Undermine White's spearhead on e5 right away. [%cal Gd7d6,Rd6e5] [%csl Re5] }
  5. f4 { The Four Pawns Attack: ambitious, but leaves White's center vulnerable. }
  5... dxe5 { Open lines before White can consolidate. [%cal Gd6e5] }
  6. fxe5
  6... Nc6! { Develop with pressure against d4. [%cal Gb8c6,Rc6d4] [%csl Rd4] }
  7. Be3
  7... Bf5 { Claim the active b1-h7 diagonal before closing the chain with ...e6. [%cal Gc8f5] }
)
3... d6 { Immediately challenge White's advanced e5 pawn. [%cal Gd7d6,Rd6e5] [%csl Re5] }
4. Nf3 { The Modern Variation: White develops naturally instead of overextending. }
(4. c4 { The Exchange Variation setup. }
  4... Nb6 { Step aside and keep pressure on c4 and d4. [%cal Gd5b6,Rb6c4] }
  5. exd6
  5... cxd6! { Recapture toward the center to open the c-file and keep an unbalanced, fighting pawn structure. [%cal Gc7d6] [%csl Gd6] }
)
4... Bg4! { Pin the f3 knight to intensify pressure on the d4 and e5 squares. [%cal Gc8g4,Rg4f3] [%csl Rf3] }
5. Be2
5... e6 { Solidify d5 and open the diagonal for your dark-squared bishop. [%cal Ge7e6,Gf8e7] }
6. O-O
6... Be7 { Prepare kingside castling; next ideas are ...O-O, ...Nc6, and ...Nb6 to attack White's center. [%cal Gf8e7,Ge8g8] }
`,
    exercisesBySanPly: {
      'Nf6:2': {
        prompt: "What is the core hypermodern idea behind 1...Nf6 in Alekhine's Defense?",
        choices: [
          'To lock the center closed and play for a draw',
          'To lure White’s central pawns forward so they become targets to undermine with ...d6 and ...c5',
          'To trap White’s queen on d1',
        ],
        answerIndex: 1,
        explanation:
          "Alekhine's Defense tempts White into building a big pawn center (e5, d4, c4/f4) that Black immediately attacks with ...d6, ...Nc6, and ...Bg4.",
      },
      'cxd6:10': {
        prompt: 'In the Exchange Variation (5. exd6), why is 5...cxd6 often preferred over 5...exd6?',
        choices: [
          'It creates an asymmetrical pawn structure with active play on the c-file and central counterchances',
          '5...exd6 is illegal because of a pin',
          'It immediately wins a pawn',
        ],
        answerIndex: 0,
        explanation:
          '5...cxd6 keeps the position rich and asymmetrical, opens the c-file for Black’s rook, and supports a future ...d5 or ...e5 break.',
      },
    },
  },
];
