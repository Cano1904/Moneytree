/** true nur in der Testversion ohne Server (testversion/): blendet aus, was dort keinen Sinn ergibt. */
export const TEST = import.meta.env.VITE_TESTVERSION === '1';
