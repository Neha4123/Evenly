import React, { useState } from 'react';
import { navTo } from '../../store/evenlyStore';
import { CalcPad, Card, ProfileBack, Title } from '../ui/Shared';

export function CalculatorScreen() {
  const [expr, setExpr] = useState('');
  return (
    <div className="stack">
      <ProfileBack onBack={() => navTo('more')} />
      <Title text="Calculator" focus={false} />
      <Card>
        <CalcPad expr={expr} onChange={setExpr} />
      </Card>
    </div>
  );
}
