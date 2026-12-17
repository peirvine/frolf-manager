// expect.closeTo exists in the Jest version react-scripts runs, but not in its type definitions
declare namespace jest {
  interface Expect {
    closeTo(expected: number, numDigits?: number): number
  }
}
